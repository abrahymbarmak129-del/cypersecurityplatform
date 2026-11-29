// ============================================================================
// Title: Web Serial API Hook | خطّاف واجهة Web Serial
// Description (EN): React hook that manages a Web Serial API connection to an ESP32 at 115200 baud. Handles port selection, opening, line-by-line reading via TextDecoderStream, JSON parsing with graceful plain-text fallback, clean error logging, AND sending commands back to the ESP32 over the writable stream. Exposes connection status, latest parsed data, raw/text lines, and a sendCommand function to the UI.
// الوصف (AR): خطّاف React يدير اتصال Web Serial بـ ESP32 بمعدل 115200 بود. يعالج اختيار المنفذ والفتح والقراءة سطرًا بسطر عبر TextDecoderStream وتحليل JSON مع بديل آمن للنص العادي، وتسجيل أخطاء نظيف، وإرسال الأوامر إلى ESP32 عبر دفق الكتابة. يكشف حالة الاتصال وآخر بيانات محلّلة والأسطر الخام/النصية ودالة sendCommand للواجهة.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from "react";
import type { Esp32SerialData, SerialStatus } from "../lib/types";

/* Title: Web Serial Type Declarations | تعريفات أنواع Web Serial
   Description (EN): Minimal type declarations for the Web Serial API so TypeScript compiles without external types. Covers Serial, SerialPort, SerialOptions, and the readable stream.
   الوصف (AR): تعريفات أنواع أدنى لواجهة Web Serial لتجميع TypeScript بدون أنواع خارجية. تغطي Serial وSerialPort وSerialOptions ودفق القراءة.
*/
interface SerialOptions {
  baudRate: number;
  dataBits?: number;
  stopBits?: number;
  parity?: string;
  bufferSize?: number;
  flowControl?: string;
}

interface SerialPortLike {
  open(options: SerialOptions): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

interface SerialLike {
  requestPort(options?: Record<string, unknown>): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}

interface NavigatorWithSerial extends Navigator {
  serial?: SerialLike;
}

/* Title: Line Splitter Transform | تحويل تقسيم الأسطر
   Description (EN): A TransformStream that splits incoming chunks into newline-delimited lines, buffering partial lines across chunks. Used to feed TextDecoderStream output line-by-line to the reader loop.
   الوصف (AR): تحويل TransformStream يقسم الأجزاء الواردة إلى أسطر محدودة بأسطر جديدة، مع تخزين الأسطر الجزئية عبر الأجزاء. يُستخدم لتمرير مخرجات TextDecoderStream سطرًا بسطر إلى حلقة القارئ.
*/
class LineSplitterStream extends TransformStream<string, string> {
  constructor() {
    let buffer = "";
    super({
      transform(chunk, controller) {
        buffer += chunk;
        const lines = buffer.split(/\r?\n/);
        // Keep the last (possibly partial) line in the buffer
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.length > 0) controller.enqueue(line);
        }
      },
      flush(controller) {
        if (buffer.length > 0) controller.enqueue(buffer);
      },
    });
  }
}

/* Title: Use Serial Hook | خطّاف المنفذ التسلسلي
   Description (EN): The main hook consumed by the UI. Returns connection status, connect/disconnect functions, the latest parsed ESP32 data, the last raw line, an error message, and whether the browser supports Web Serial.
   الوصف (AR): الخطّاف الرئيسي الذي تستخدمه الواجهة. يرجع حالة الاتصال ودوال الاتصال/القطع وآخر بيانات ESP32 محلّلة وآخر سطر خام ورسالة خطأ وما إذا كان المتصفح يدعم Web Serial.
*/
export function useSerial(onData?: (data: Esp32SerialData, raw: string) => void, onRawLine?: (raw: string) => void) {
  const [status, setStatus] = useState<SerialStatus>("disconnected");
  const [lastData, setLastData] = useState<Esp32SerialData | null>(null);
  const [lastRaw, setLastRaw] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");

  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<string> | null>(null);
  const readableStreamRef = useRef<ReadableStream<Uint8Array> | null>(null);
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const keepReadingRef = useRef(false);
  const onDataRef = useRef(onData);
  const onRawLineRef = useRef(onRawLine);
  onDataRef.current = onData;
  onRawLineRef.current = onRawLine;

  /* Title: Browser Support Check | فحص دعم المتصفح
     Description (EN): Whether navigator.serial exists (Chrome/Edge over HTTPS). Safari and Firefox do not support Web Serial.
     الوصف (AR): هل navigator.serial موجود (Chrome/Edge عبر HTTPS). Safari وFirefox لا يدعمان Web Serial.
  */
  const isSupported = typeof navigator !== "undefined" && !!(navigator as NavigatorWithSerial).serial;

  /* Title: Open Port & Start Reading | فتح المنفذ وبدء القراءة
     Description (EN): Internal helper that opens the given port at 115200 baud, sets up the writer for outbound commands, builds the read pipeline (bytes -> text -> line-split), and starts the read loop. Returns true on success.
     الوصف (AR): مساعد داخلي يفتح المنفذ المعطى بمعدل 115200 بود، يُعدّ الكاتب للأوامر الصادرة، يبني خط القراءة (بايت -> نص -> تقسيم أسطر)، ويبدأ حلقة القراءة. يُرجع true عند النجاح.
  */
  const openPort = useCallback(async (port: SerialPortLike): Promise<boolean> => {
    try {
      await port.open({ baudRate: 115200 });
    } catch (err) {
      // Port may already be open during auto-reconnect; ignore that specific error
      if (!(err instanceof DOMException && err.name === "InvalidStateError")) {
        throw err;
      }
    }

    portRef.current = port;
    setStatus("connected");
    setErrorMessage("");
    keepReadingRef.current = true;

    // Set up the writer for outbound commands to the ESP32
    try {
      if (port.writable) {
        writerRef.current = port.writable.getWriter();
      }
    } catch (err) {
      console.warn("Could not acquire serial writer:", err);
    }

    // Set up the read pipeline: raw bytes -> text -> line-split
    readableStreamRef.current = port.readable;
    const decoder = new TextDecoderStream();
    const lineSplitter = new LineSplitterStream();
    const lineStream = port.readable!.pipeThrough(decoder).pipeThrough(lineSplitter);
    readerRef.current = lineStream.getReader();

    // Read loop
    const readLoop = async () => {
      try {
        while (keepReadingRef.current) {
          const { done, value } = await readerRef.current!.read();
          if (done) break;
          if (value == null) continue;

          const raw = value;
          setLastRaw(raw);
          onRawLineRef.current?.(raw);

          // Attempt JSON parse; fall back to plain text gracefully
          try {
            const parsed = JSON.parse(raw) as Esp32SerialData;
            setLastData(parsed);
            onDataRef.current?.(parsed, raw);
          } catch {
            // Not JSON — keep the raw text but do not crash
            setLastData((prev) => prev); // no-op to avoid losing last valid data
          }
        }
      } catch (err) {
        if (keepReadingRef.current) {
          // Real read error (not intentional disconnect)
          console.error("Serial read error:", err);
          setStatus("error");
          setErrorMessage(err instanceof Error ? err.message : String(err));
        }
      }
    };
    void readLoop();
    return true;
  }, []);

  /* Title: Connect to ESP32 | الاتصال بـ ESP32
     Description (EN): Requests a serial port from the user (via the browser port-picker popup), opens it at 115200 baud, and begins bidirectional communication. Errors are caught and surfaced via status + errorMessage.
     الوصف (AR): يطلب منفذًا تسلسليًا من المستخدم (عبر نافذة اختيار المنفذ في المتصفح)، يفتحه بمعدل 115200 بود، ويبدأ اتصالًا ثنائي الاتجاه. تُلتقط الأخطاء وتُظهر عبر الحالة ورسالة الخطأ.
  */
  const connect = useCallback(async () => {
    if (!isSupported) {
      setStatus("error");
      setErrorMessage("Web Serial API not supported in this browser");
      return;
    }
    if (portRef.current) return;

    setStatus("connecting");
    setErrorMessage("");

    try {
      const serial = (navigator as NavigatorWithSerial).serial!;
      const port = await serial.requestPort();
      await openPort(port);
    } catch (err) {
      console.error("Serial connection error:", err);
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : String(err));
      portRef.current = null;
    }
  }, [isSupported, openPort]);

  /* Title: Auto-Reconnect to Paired ESP32 | إعادة الاتصال التلقائي بـ ESP32 المُقترن
     Description (EN): On mount, checks navigator.serial.getPorts() for previously paired ports and auto-opens the first one, so the user does not need to click Connect again after a page reload.
     الوصف (AR): عند التركيب، يفحص navigator.serial.getPorts() عن المنافذ المُقترنة مسبقًا ويفتح أولها تلقائيًا، حتى لا يحتاج المستخدم للنقر على "اتصل" مرة أخرى بعد إعادة تحميل الصفحة.
  */
  useEffect(() => {
    if (!isSupported) return;
    let cancelled = false;
    (async () => {
      try {
        const serial = (navigator as NavigatorWithSerial).serial!;
        const ports = await serial.getPorts();
        if (cancelled || ports.length === 0 || portRef.current) return;
        setStatus("connecting");
        await openPort(ports[0]);
      } catch (err) {
        if (!cancelled) {
          console.warn("Auto-reconnect failed:", err);
          setStatus("disconnected");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isSupported, openPort]);

  /* Title: Disconnect from ESP32 | قطع الاتصال من ESP32
     Description (EN): Stops the read loop, releases the writer, cancels the reader, closes the port, and resets state to disconnected.
     الوصف (AR): يوقف حلقة القراءة، يحرر الكاتب، يلغي القارئ، يغلق المنفذ، ويعيد الحالة إلى غير متصل.
  */
  const disconnect = useCallback(async () => {
    keepReadingRef.current = false;
    try {
      if (writerRef.current) {
        await writerRef.current.close().catch(() => {});
        writerRef.current.releaseLock();
        writerRef.current = null;
      }
    } catch {
      // ignore writer close errors
    }
    try {
      if (readerRef.current) {
        await readerRef.current.cancel().catch(() => {});
        readerRef.current.releaseLock();
        readerRef.current = null;
      }
    } catch {
      // ignore cancel errors
    }
    try {
      if (portRef.current) {
        await portRef.current.close();
        portRef.current = null;
      }
    } catch {
      // ignore close errors
    }
    readableStreamRef.current = null;
    setStatus("disconnected");
  }, []);

  /* Title: Send Command to ESP32 | إرسال أمر إلى ESP32
     Description (EN): Serializes the given object as JSON + a newline and writes it to the ESP32 via the port's writable stream. Returns true on success, false if not connected or the write fails. Safe to call even when no writer is available.
     الوصف (AR): يُسلسل الكائن المعطى كـ JSON + سطر جديد ويكتبه إلى ESP32 عبر دفق الكتابة للمنفذ. يُرجع true عند النجاح وfalse إذا لم يكن متصلًا أو فشلت الكتابة. آمن للاستدعاء حتى بدون توفر كاتب.
  */
  const sendCommand = useCallback(async (data: object): Promise<boolean> => {
    if (!portRef.current || status !== "connected") return false;
    try {
      // Re-acquire the writer if it was released (e.g. after a reconnect cycle)
      if (!writerRef.current && portRef.current.writable) {
        writerRef.current = portRef.current.writable.getWriter();
      }
      if (!writerRef.current) return false;
      const payload = JSON.stringify(data) + "\n";
      await writerRef.current.write(new TextEncoder().encode(payload));
      return true;
    } catch (err) {
      console.error("Serial write error:", err);
      setErrorMessage(err instanceof Error ? err.message : String(err));
      return false;
    }
  }, [status]);

  /* Title: Cleanup on Unmount | التنظيف عند إلغاء التركيب
     Description (EN): Disconnects the serial port when the hook unmounts to avoid leaking the port lock.
     الوصف (AR): يقطع اتصال المنفذ التسلسلي عند إلغاء تركيب الخطّاف لتفادي تسريب قفل المنفذ.
  */
  useEffect(() => {
    return () => {
      keepReadingRef.current = false;
      if (writerRef.current) {
        writerRef.current.close().catch(() => {});
        writerRef.current.releaseLock();
        writerRef.current = null;
      }
      if (readerRef.current) {
        readerRef.current.cancel().catch(() => {});
        readerRef.current = null;
      }
      if (portRef.current) {
        portRef.current.close().catch(() => {});
        portRef.current = null;
      }
    };
  }, []);

  return {
    status,
    lastData,
    lastRaw,
    errorMessage,
    isSupported,
    connect,
    disconnect,
    sendCommand,
  };
}
