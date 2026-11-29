// ============================================================================
// Title: Web Serial API Hook | خطّاف واجهة Web Serial
// Description (EN): React hook that manages a Web Serial API connection to an ESP32 at 115200 baud. Handles port selection, opening, line-by-line reading via TextDecoderStream, JSON parsing with graceful plain-text fallback, and clean error logging. Exposes connection status, latest parsed data, and raw/text lines to the UI.
// الوصف (AR): خطّاف React يدير اتصال Web Serial بـ ESP32 بمعدل 115200 بود. يعالج اختيار المنفذ والفتح والقراءة سطرًا بسطر عبر TextDecoderStream وتحليل JSON مع بديل آمن للنص العادي، وتسجيل أخطاء نظيف. يكشف حالة الاتصال وآخر بيانات محلّلة والأسطر الخام/النصية للواجهة.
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

  /* Title: Connect to ESP32 | الاتصال بـ ESP32
     Description (EN): Requests a serial port from the user, opens it at 115200 baud, and begins reading newline-delimited lines. Each line is parsed as JSON; if parsing fails the raw text is kept and the callback is invoked. Errors are caught and surfaced via status + errorMessage.
     الوصف (AR): يطلب منفذًا تسلسليًا من المستخدم، يفتحه بمعدل 115200 بود، ويبدأ قراءة الأسطر المحدودة بأسطر جديدة. يُحلل كل سطر كـ JSON؛ إذا فشل التحليل يُحتفظ بالنص الخام ويُستدعى رد النداء. تُلتقط الأخطاء وتُظهر عبر الحالة ورسالة الخطأ.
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
      portRef.current = port;
      await port.open({ baudRate: 115200 });
      setStatus("connected");
      keepReadingRef.current = true;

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
    } catch (err) {
      console.error("Serial connection error:", err);
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : String(err));
      portRef.current = null;
    }
  }, [isSupported]);

  /* Title: Disconnect from ESP32 | قطع الاتصال من ESP32
     Description (EN): Stops the read loop, cancels the reader, closes the port, and resets state to disconnected.
     الوصف (AR): يوقف حلقة القراءة، يلغي القارئ، يغلق المنفذ، ويعيد الحالة إلى غير متصل.
  */
  const disconnect = useCallback(async () => {
    keepReadingRef.current = false;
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

  /* Title: Cleanup on Unmount | التنظيف عند إلغاء التركيب
     Description (EN): Disconnects the serial port when the hook unmounts to avoid leaking the port lock.
     الوصف (AR): يقطع اتصال المنفذ التسلسلي عند إلغاء تركيب الخطّاف لتفادي تسريب قفل المنفذ.
  */
  useEffect(() => {
    return () => {
      keepReadingRef.current = false;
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
  };
}
