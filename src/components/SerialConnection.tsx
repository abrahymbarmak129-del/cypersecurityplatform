// ============================================================================
// Title: Serial Connection Component | مكوّن الاتصال التسلسلي
// Description (EN): Renders a "Connect ESP32" / "Disconnect" button with a clear connection status indicator (Disconnected / Connecting / Connected / Error), the baud rate, and the latest ESP32 sensor reading + last raw message. Designed to sit inside the Hardware Monitor panel.
// الوصف (AR): يعرض زر "اتصل بـ ESP32" / "قطع الاتصال" مع مؤشر حالة اتصال واضح (غير متصل / جاري الاتصال / متصل / خطأ)، ومعدل البود، وآخر قراءة مستشعر ESP32 وآخر رسالة خام. مصمم للجلوس داخل لوح مراقبة الهاردوير.
// ============================================================================

import { useState } from "react";
import { Usb, Loader2, AlertCircle, CheckCircle2, Unplug, Activity, Send } from "lucide-react";
import type { Esp32SerialData, SerialStatus } from "../lib/types";
import { useLang } from "../i18n";

/* Title: Status Config Map | خريطة إعداد الحالة
   Description (EN): Maps each serial status to its dot color, label key, icon, and text color for the indicator.
   الوصف (AR): تربط كل حالة تسلسلية بلون النقطة ومفتاح التسمية والأيقونة ولون النص للمؤشر.
*/
const STATUS_CONFIG: Record<SerialStatus, { dot: string; labelKey: string; text: string; icon: React.ReactNode }> = {
  disconnected: { dot: "bg-slate-500", labelKey: "serial.disconnected", text: "text-slate-400", icon: <Unplug className="h-3.5 w-3.5" /> },
  connecting: { dot: "bg-amber-400 led-pulse", labelKey: "serial.connecting", text: "text-amber-300", icon: <Loader2 className="h-3.5 w-3.5 animate-spin" /> },
  connected: { dot: "bg-emerald-400 led-pulse", labelKey: "serial.connected", text: "text-emerald-300", icon: <CheckCircle2 className="h-3.5 w-3.5" /> },
  error: { dot: "bg-rose-500 led-pulse", labelKey: "serial.error", text: "text-rose-300", icon: <AlertCircle className="h-3.5 w-3.5" /> },
};

/* Title: Serial Connection Component | مكوّن الاتصال التسلسلي
   Description (EN): The button + status indicator + live data display. Receives serial state and callbacks from the parent.
   الوصف (AR): الزر + مؤشر الحالة + عرض البيانات الحية. يستقبل حالة المنفذ التسلسلي وردود النداء من الأب.
*/
export function SerialConnection({
  status,
  isSupported,
  errorMessage,
  lastData,
  lastRaw,
  onConnect,
  onDisconnect,
  onSendCommand,
}: {
  status: SerialStatus;
  isSupported: boolean;
  errorMessage: string;
  lastData: Esp32SerialData | null;
  lastRaw: string;
  onConnect: () => void;
  onDisconnect: () => void;
  onSendCommand?: (data: object) => Promise<boolean>;
}) {
  const { t } = useLang();
  const cfg = STATUS_CONFIG[status];
  const isConnected = status === "connected";
  const isConnecting = status === "connecting";
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  /* Title: Send Test Command Handler | معالج إرسال أمر اختبار
     Description (EN): Sends a test JSON command ({"cmd":"ping"}) to the ESP32 and shows a success/failure indicator for 2.5s.
     الوصف (AR): يرسل أمر JSON اختبار ({"cmd":"ping"}) إلى ESP32 ويُظهر مؤشر نجاح/فشل لمدة 2.5 ثانية.
  */
  const handleSend = async () => {
    if (!onSendCommand || sending) return;
    setSending(true);
    setSendFeedback(null);
    const ok = await onSendCommand({ cmd: "ping", ts: Date.now() });
    setSending(false);
    setSendFeedback({ ok, text: ok ? t("serial.commandSent") : t("serial.sendError") });
    setTimeout(() => setSendFeedback(null), 2500);
  };

  return (
    <div className="rounded-lg border border-cyan-500/20 bg-[#05080f] p-3">
      {/* Header row: title + baud */}
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
          <Usb className="h-3.5 w-3.5" />
          {t("serial.title")}
        </div>
        <span className="font-mono-cyber text-[10px] text-slate-500">115200 {t("serial.baud")}</span>
      </div>

      {/* Status indicator */}
      <div className="mb-3 flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${cfg.dot}`} />
        <span className={`flex items-center gap-1 text-xs font-semibold ${cfg.text}`}>
          {cfg.icon}
          {t(cfg.labelKey)}
        </span>
      </div>

      {/* Error message */}
      {status === "error" && errorMessage && (
        <div className="mb-3 rounded border border-rose-500/20 bg-rose-500/5 p-2 text-[10px] text-rose-300/90" dir="ltr">
          {errorMessage}
        </div>
      )}

      {/* Unsupported browser notice */}
      {!isSupported && (
        <div className="mb-3 rounded border border-amber-500/20 bg-amber-500/5 p-2 text-[10px] text-amber-300/90">
          {t("serial.unsupported")}
        </div>
      )}

      {/* Connect / Disconnect button */}
      <button
        type="button"
        onClick={isConnected ? onDisconnect : onConnect}
        disabled={isConnecting || !isSupported}
        className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
          isConnected
            ? "border-rose-400/50 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
            : "border-cyan-400/50 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25"
        }`}
      >
        {isConnecting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : isConnected ? (
          <Unplug className="h-4 w-4" />
        ) : (
          <Usb className="h-4 w-4" />
        )}
        {isConnected ? t("serial.disconnect") : t("serial.connect")}
      </button>

      {/* Manual send-command test button (only when connected) */}
      {isConnected && onSendCommand && (
        <div className="mt-2">
          <button
            type="button"
            onClick={handleSend}
            disabled={sending}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-300 transition-all duration-200 hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {t("serial.sendCommand")}
          </button>
          {sendFeedback && (
            <div
              dir="ltr"
              className={`mt-1.5 rounded border px-2 py-1 text-[10px] font-mono-cyber ${
                sendFeedback.ok
                  ? "border-emerald-500/20 bg-emerald-500/5 text-emerald-300"
                  : "border-rose-500/20 bg-rose-500/5 text-rose-300"
              }`}
            >
              {sendFeedback.ok ? `{"cmd":"ping"}` : sendFeedback.text}
            </div>
          )}
        </div>
      )}

      {/* Live ESP32 data (only when connected or data exists) */}
      {status === "connected" && (
        <div className="mt-3 space-y-2 border-t border-white/5 pt-3">
          {/* Sensor reading */}
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Activity className="h-3 w-3" />
              {t("serial.sensor")}
            </span>
            <span className="font-mono-cyber text-cyan-300">
              {lastData?.sensor != null ? lastData.sensor : "—"}
              {lastData?.alert ? "  ⚠" : ""}
            </span>
          </div>
          {/* Last raw message */}
          <div>
            <div className="mb-1 text-[10px] text-slate-500">{t("serial.lastMessage")}</div>
            <div className="max-h-16 overflow-auto rounded bg-[#0a1428] p-1.5 font-mono-cyber text-[10px] text-slate-300" dir="ltr">
              {lastRaw || t("serial.noData")}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
