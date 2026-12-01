// ============================================================================
// Title: ESP32 Live Telemetry Panel | لوح قياسات ESP32 الحية
// Description (EN): Renders the live hardware telemetry panel: connection state (Serial connected / HTTP polling / demo mode), the latest sensor value, the alert state with a prominent indicator, the expected JSON payload format, an optional HTTP endpoint input, and a scrolling list of recent readings. Works entirely in the active language.
// الوصف (AR): يعرض لوح قياسات الهاردوير الحية: حالة الاتصال (سيريال متصل / استقصاء HTTP / وضع تجريبي)، أحدث قيمة حساس، حالة التنبيه بمؤشر بارز، شكل حمولة JSON المتوقعة، حقل نقطة HTTP الاختيارية، وقائمة متداولة بالقراءات الأخيرة. يعمل بالكامل باللغة النشطة.
// ============================================================================

import { useEffect, useRef, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Radio, Webhook, Wifi, WifiOff } from "lucide-react";
import type { Esp32Telemetry, SerialStatus } from "../lib/types";
import { CyberPanel, Badge } from "./ui";
import { useLang } from "../i18n";

/* Title: Telemetry Panel Props | خصائص لوح القياسات
   Description (EN): The panel receives the latest reading, the alert flag, the serial connection status, the HTTP endpoint + error, and the recent-reading history.
   الوصف (AR): يستقبل اللوح أحدث قراءة وعلامة التنبيه وحالة الاتصال السيريالي ونقطة HTTP وخطأها وسجل القراءات الأخيرة.
*/
interface TelemetryPanelProps {
  latest: Esp32Telemetry | null;
  alertActive: boolean;
  serialStatus: SerialStatus;
  httpEndpoint: string;
  onHttpEndpointChange: (url: string) => void;
  httpError: string;
  history: Esp32Telemetry[];
}

/* Title: Source Badge Config | إعداد شارة المصدر
   Description (EN): Maps each data source to its label key, color, and icon for the connection-state row.
   الوصف (AR): تربط كل مصدر بيانات بمفتاح التسمية واللون والأيقونة لصف حالة الاتصال.
*/
const SOURCE_CONFIG = {
  serial: { key: "telemetry.sourceSerial", color: "green" as const, icon: <Wifi className="h-3 w-3" /> },
  http: { key: "telemetry.sourceHttp", color: "cyan" as const, icon: <Webhook className="h-3 w-3" /> },
  mock: { key: "telemetry.sourceMock", color: "amber" as const, icon: <Radio className="h-3 w-3" /> },
};

/* Title: ESP32 Live Telemetry Panel | لوح قياسات ESP32 الحية
   Description (EN): The full panel component consumed by the Attack Simulator view.
   الوصف (AR): مكوّن اللوح الكامل الذي تستخدمه واجهة محاكي الهجمات.
*/
export function Esp32TelemetryPanel({
  latest,
  alertActive,
  serialStatus,
  httpEndpoint,
  onHttpEndpointChange,
  httpError,
  history,
}: TelemetryPanelProps) {
  const { t, lang } = useLang();
  const dir = lang === "ar" ? "rtl" : "ltr";
  const source = latest?.source ?? "mock";
  const srcCfg = SOURCE_CONFIG[source];
  const isConnected = serialStatus === "connected" || source === "http";

  return (
    <CyberPanel
      title={t("telemetry.title")}
      icon={<Activity className="h-4 w-4" />}
      accent={alertActive ? "red" : isConnected ? "green" : "amber"}
    >
      {/* Connection state row */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              serialStatus === "connected" ? "bg-emerald-400 led-pulse" : source === "http" ? "bg-cyan-400 led-pulse" : "bg-slate-500"
            }`}
          />
          <span className={`flex items-center gap-1.5 text-xs font-semibold ${serialStatus === "connected" ? "text-emerald-300" : source === "http" ? "text-cyan-300" : "text-slate-400"}`}>
            {serialStatus === "connected" ? <Wifi className="h-3.5 w-3.5" /> : source === "http" ? <Webhook className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {serialStatus === "connected" ? t("telemetry.sourceSerial") : source === "http" ? t("telemetry.sourceHttp") : t("telemetry.mockNote")}
          </span>
        </div>
        <Badge color={srcCfg.color}>{srcCfg.icon}{t(srcCfg.key)}</Badge>
      </div>

      {/* Latest reading cards */}
      <div className="mb-4 grid grid-cols-3 gap-2" dir={dir}>
        {/* Sensor pin */}
        <div className="rounded-lg border border-white/10 bg-[#0a1428] p-2.5">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{t("telemetry.sensorPin")}</div>
          <div className="font-mono-cyber text-sm text-slate-200">{latest?.sensor ?? "—"}</div>
        </div>
        {/* Sensor value */}
        <div className="rounded-lg border border-white/10 bg-[#0a1428] p-2.5">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{t("telemetry.sensorValue")}</div>
          <div className={`font-mono-cyber text-lg font-bold ${alertActive ? "text-rose-300 text-glow-red" : "text-cyan-300"}`}>
            {latest?.sensorValue != null ? latest.sensorValue : "--"}
          </div>
        </div>
        {/* Alert status */}
        <div className={`rounded-lg border p-2.5 ${alertActive ? "border-rose-500/40 bg-rose-500/10 alarm-flash" : "border-emerald-500/20 bg-emerald-500/5"}`}>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{t("telemetry.alertStatus")}</div>
          <div className={`flex items-center gap-1.5 text-xs font-bold ${alertActive ? "text-rose-300" : "text-emerald-300"}`}>
            {alertActive ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            {alertActive ? t("telemetry.alertOn") : t("telemetry.alertOff")}
          </div>
        </div>
      </div>

      {/* HTTP endpoint config */}
      <div className="mb-4 rounded-lg border border-white/10 bg-[#0a1428] p-3">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
          <Webhook className="h-3.5 w-3.5" />
          {t("telemetry.httpEndpoint")}
        </div>
        <input
          type="text"
          value={httpEndpoint}
          onChange={(e) => onHttpEndpointChange(e.target.value)}
          placeholder={t("telemetry.httpPlaceholder")}
          dir="ltr"
          className="w-full rounded border border-white/10 bg-[#05080f] px-3 py-2 font-mono-cyber text-xs text-slate-200 outline-none focus:border-cyan-400/50"
        />
        <p className="mt-2 text-[10px] text-slate-500" dir={dir}>{t("telemetry.httpNote")}</p>
        {httpError && (
          <div className="mt-2 rounded border border-rose-500/20 bg-rose-500/5 px-2 py-1 text-[10px] text-rose-300" dir="ltr">
            {t("telemetry.httpError")}: {httpError}
          </div>
        )}
        {/* Expected payload format */}
        <div className="mt-2">
          <div className="mb-1 text-[10px] text-slate-500">{t("telemetry.payloadFormat")}</div>
          <pre className="overflow-auto rounded border border-white/5 bg-[#05080f] p-2 font-mono-cyber text-[10px] text-cyan-300/80" dir="ltr">
{`{"sensor":"34","sensorValue":210,"alertTriggered":false}`}
          </pre>
        </div>
      </div>

      {/* Recent readings */}
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <Activity className="h-3.5 w-3.5" />
          {t("telemetry.history")}
        </div>
        <div className="max-h-36 space-y-1 overflow-auto rounded bg-[#05080f] p-2" dir="ltr">
          {history.length === 0 && <div className="text-[10px] text-slate-600">—</div>}
          {history.map((item, idx) => (
            <div key={`${item.receivedAt}-${idx}`} className="flex items-center justify-between font-mono-cyber text-[10px]">
              <span className="text-slate-500">{item.receivedAt}</span>
              <span className="text-slate-400">{t(SOURCE_CONFIG[item.source].key)}</span>
              <span className={item.alertTriggered ? "text-rose-300" : "text-cyan-300"}>{item.sensorValue}</span>
              <span className={item.alertTriggered ? "text-rose-400" : "text-slate-600"}>{item.alertTriggered ? "⚠" : "OK"}</span>
            </div>
          ))}
        </div>
      </div>
    </CyberPanel>
  );
}

/* Title: Telemetry History Helper | مساعد سجل القياسات
   Description (EN): Small helper exported for parents: keeps the most recent N readings at the front of the list.
   الوصف (AR): مساعد صغير مُصدَّر للآباء: يحفظ أحدث N قراءة في مقدمة القائمة.
*/
export function useTelemetryHistory(latest: Esp32Telemetry | null, max = 8): Esp32Telemetry[] {
  const [history, setHistory] = useState<Esp32Telemetry[]>([]);
  const lastRef = useRef<Esp32Telemetry | null>(null);
  useEffect(() => {
    if (!latest) return;
    const last = lastRef.current;
    lastRef.current = latest;
    if (last && last.receivedAt === latest.receivedAt && last.sensorValue === latest.sensorValue) return;
    setHistory((prev) => [latest, ...prev].slice(0, max));
  }, [latest, max]);
  return history;
}
