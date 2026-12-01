// ============================================================================
// Title: ESP32 Telemetry Hook | خطّاف قياسات ESP32
// Description (EN): React hook that receives live hardware telemetry from an ESP32 as JSON payloads shaped {"sensor":"34","sensorValue":number,"alertTriggered":boolean}. Accepts data from three sources: (1) pushed in from the Web Serial hook when a device is connected, (2) polled from a configurable HTTP endpoint, or (3) generated as demo/mock data when no device is connected so the panel always shows something meaningful. Normalizes every payload into an Esp32Telemetry record and exposes the latest reading plus connection state.
// الوصف (AR): خطّاف React يستقبل قياسات الهاردوير الحية من ESP32 كحمولات JSON بشكل {"sensor":"34","sensorValue":number,"alertTriggered":boolean}. يستقبل البيانات من ثلاثة مصادر: (1) مُدخلة من خطّاف Web Serial عند اتصال الجهاز، (2) مُستطلعة من نقطة HTTP قابلة للتهيئة، أو (3) مُولّدة كبيانات تجريبية عند عدم اتصال أي جهاز ليعرض اللوح دائمًا شيئًا مفيدًا. يُوحّد كل حمولة في سجل Esp32Telemetry ويكشف أحدث قراءة وحالة الاتصال.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from "react";
import type { Esp32SerialData, Esp32Telemetry, SerialStatus } from "../lib/types";

/* Title: Mock Telemetry Generator | مولّد القياسات التجريبية
   Description (EN): Produces a plausible demo sensor reading that oscillates around a baseline and randomly triggers the alert flag roughly every 6th tick, so the live panel demonstrates the full alert flow without hardware.
   الوصف (AR): يُنتج قراءة مستشعر تجريبية معقولة تتأرجح حول خط أساس ويُشغّل علامة التنبيه عشوائيًا تقريبًا كل سادس نبضة، ليعرض اللوح الحي مسار التنبيه الكامل بدون هاردوير.
*/
function makeMockTelemetry(tick: number): Esp32Telemetry {
  const sensorValue = Math.round(180 + Math.sin(tick / 3) * 60 + Math.random() * 40);
  return {
    sensor: "34",
    sensorValue,
    alertTriggered: sensorValue > 265,
    receivedAt: new Date().toLocaleTimeString(),
    source: "mock",
  };
}

/* Title: Normalize Incoming Payload | توحيد الحمولة الواردة
   Description (EN): Validates and normalizes a raw payload (from serial JSON, HTTP JSON, or a string) into an Esp32Telemetry record. Accepts both the documented shape (sensor/sensorValue/alertTriggered) and the legacy simulator shape (sensor/alert). Returns null when the payload cannot be interpreted.
   الوصف (AR): يتحقق من صحة الحمولة الخام (من JSON سيريال أو HTTP أو نص) ويُوحّدها في سجل Esp32Telemetry. يقبل الشكل المُوثّق (sensor/sensorValue/alertTriggered) وشكل المحاكاة القديم (sensor/alert). يُرجع null عندما لا يمكن تفسير الحمولة.
*/
function normalizePayload(raw: unknown, source: "serial" | "http"): Esp32Telemetry | null {
  if (raw == null || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  // sensorValue: accept number or numeric string
  let sensorValue: number | undefined = undefined;
  if (typeof obj.sensorValue === "number") sensorValue = obj.sensorValue;
  else if (typeof obj.sensorValue === "string" && obj.sensorValue.trim() !== "") {
    const n = Number(obj.sensorValue);
    if (!Number.isNaN(n)) sensorValue = n;
  }
  // Legacy simulator shape: numeric "sensor" field carries the value
  if (sensorValue === undefined && typeof obj.sensor === "number") sensorValue = obj.sensor;
  if (sensorValue === undefined) return null;

  // alertTriggered: accept boolean or legacy "alert" boolean
  const alertTriggered =
    typeof obj.alertTriggered === "boolean"
      ? obj.alertTriggered
      : typeof obj.alert === "boolean"
        ? obj.alert
        : false;

  const sensorLabel = typeof obj.sensor === "string" ? obj.sensor : String(obj.sensor ?? "34");
  return {
    sensor: sensorLabel,
    sensorValue,
    alertTriggered,
    receivedAt: new Date().toLocaleTimeString(),
    source,
  };
}

/* Title: Use ESP32 Telemetry Hook | خطّاف قياسات ESP32
   Description (EN): The main hook consumed by the UI. Keeps the latest normalized reading, tracks whether the alert flag is currently latched, polls an optional HTTP endpoint every 1.5s, generates mock data when no live source is feeding the panel, and invokes the onAlert callback whenever a reading crosses the alert threshold.
   الوصف (AR): الخطّاف الرئيسي الذي تستخدمه الواجهة. يحفظ أحدث قراءة مُوحّدة، يتتبع ما إذا كانت علامة التنبيه مُعلّقة حاليًا، يستطلع نقطة HTTP الاختيارية كل 1.5 ثانية، يولّد بيانات تجريبية عندما لا يوجد مصدر حي يُغذي اللوح، ويستدعي رد النداء onAlert كلما عبرت قراءة عتبة التنبيه.
*/
export function useEsp32Telemetry(options: {
  serialStatus: SerialStatus;
  serialData: Esp32SerialData | null;
  httpEndpoint?: string;
  onAlert?: (reading: Esp32Telemetry) => void;
}) {
  const { serialStatus, serialData, httpEndpoint, onAlert } = options;

  const [latest, setLatest] = useState<Esp32Telemetry | null>(null);
  const [alertActive, setAlertActive] = useState(false);
  const [httpError, setHttpError] = useState<string>("");

  const onAlertRef = useRef(onAlert);
  onAlertRef.current = onAlert;
  const mockTickRef = useRef(0);
  const hasLiveSourceRef = useRef(false);

  /* Title: Ingest Reading | استيعاب قراءة
     Description (EN): Pushes a normalized reading into state, latches/clears the alert flag, and fires the onAlert callback on a rising alert edge.
     الوصف (AR): يُدخل قراءة مُوحّدة في الحالة، يُعلّق/يزيل علامة التنبيه، ويُطلق رد النداء onAlert عند حافة التنبيه الصاعدة.
  */
  const ingest = useCallback((reading: Esp32Telemetry) => {
    setLatest(reading);
    setAlertActive((prevActive) => {
      if (reading.alertTriggered && !prevActive) onAlertRef.current?.(reading);
      return reading.alertTriggered;
    });
  }, []);

  /* Title: Ingest Serial Data | استيعاب بيانات السيريال
     Description (EN): Feeds every parsed serial payload through the normalizer; valid readings are marked with source "serial" and mark the panel as having a live source (disabling mock mode).
     الوصف (AR): يُمرر كل حمولة سيريال محلّلة عبر المُوحّد؛ القراءات الصالحة تُعلَّم بمصدر "serial" وتُعلّم اللوح كمصدر حي (مما يُعطّل الوضع التجريبي).
  */
  useEffect(() => {
    if (!serialData) return;
    const normalized = normalizePayload(serialData, "serial");
    if (normalized) {
      hasLiveSourceRef.current = true;
      ingest(normalized);
    }
  }, [serialData, ingest]);

  /* Title: HTTP Endpoint Polling | استقصاء نقطة HTTP
     Description (EN): When an HTTP endpoint is configured, fetches JSON from it every 1.5 seconds and ingests valid payloads with source "http". Network/parse failures set a non-fatal error message.
     الوصف (AR): عند تهيئة نقطة HTTP، يجلب JSON منها كل 1.5 ثانية ويستوعب الحمولات الصالحة بمصدر "http". فشل الشبكة/التحليل يضبط رسالة خطأ غير قاتلة.
  */
  useEffect(() => {
    if (!httpEndpoint || httpEndpoint.trim() === "") {
      setHttpError("");
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(httpEndpoint, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        const normalized = normalizePayload(data, "http");
        if (normalized) {
          hasLiveSourceRef.current = true;
          setHttpError("");
          ingest(normalized);
        }
      } catch (err) {
        if (!cancelled) setHttpError(err instanceof Error ? err.message : String(err));
      }
    };
    void poll();
    const interval = setInterval(poll, 1500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [httpEndpoint, ingest]);

  /* Title: Mock Data Mode | وضع البيانات التجريبية
     Description (EN): When no serial device is connected and no HTTP endpoint is feeding data, generates a demo reading every 2 seconds so the live panel remains useful for teaching without hardware.
     الوصف (AR): عندما لا يكون هناك جهاز سيريال متصل ولا نقطة HTTP تُغذي بيانات، يولّد قراءة تجريبية كل ثانيتين ليبقى اللوح الحي مفيدًا للتعليم بدون هاردوير.
  */
  useEffect(() => {
    const hasLiveSource = serialStatus === "connected" || (httpEndpoint != null && httpEndpoint.trim() !== "");
    if (hasLiveSource) return;
    const interval = setInterval(() => {
      mockTickRef.current += 1;
      ingest(makeMockTelemetry(mockTickRef.current));
    }, 2000);
    return () => clearInterval(interval);
  }, [serialStatus, httpEndpoint, ingest]);

  return { latest, alertActive, httpError };
}
