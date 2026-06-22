import { ReactNode } from "react";
import { Message } from "../../types";

interface MessageBubbleProps {
  message: Message;
  statusIcon: ReactNode;
  formatCurrency: (value: number) => string;
}

export function MessageBubble({ message, statusIcon, formatCurrency }: MessageBubbleProps) {
  const isClientSelf = message.sentBy.type === "client";

  return (
    <div className={`flex flex-col ${isClientSelf ? "items-end" : "items-start"}`}>
      <div
        className={`max-w-[80%] rounded-2xl p-3 text-xs tracking-tight ${
          isClientSelf
            ? "bg-slate-900 text-white rounded-tr-none"
            : "bg-white text-slate-800 border border-slate-200 rounded-tl-none shadow-xs"
        }`}
      >
        <p>{message.content}</p>

        <div className="flex items-center justify-end gap-1.5 mt-2 text-[9px] font-mono opacity-80 select-none">
          <span className={isClientSelf ? "text-slate-300" : "text-slate-400"}>
            {new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>

          {isClientSelf && (
            <>
              <span>•</span>
              <span className="text-[8px] uppercase font-bold px-1 py-0.2 bg-white/10 rounded-md">
                {formatCurrency(message.cost)}
              </span>
              <span>•</span>
              <span className={message.priority === "urgent" ? "font-bold text-rose-600" : "capitalize"}>
                {message.priority === "urgent" ? "Urgente" : "Normal"}
              </span>
              <span>•</span>
              <span className="uppercase">
                {message.messageType === "sms" ? "SMS" : "WhatsApp"}
              </span>
              <span className="inline-block">{statusIcon}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
