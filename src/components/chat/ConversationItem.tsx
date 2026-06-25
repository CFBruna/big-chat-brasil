import { Conversation } from "../../types";

interface ConversationItemProps {
  conversation: Conversation;
  selected: boolean;
  onSelect: (conversation: Conversation) => void;
}

export function ConversationItem({ conversation, selected, onSelect }: ConversationItemProps) {
  return (
    <button
      onClick={() => onSelect(conversation)}
      className={`w-full p-3 rounded-xl text-left border transition-all cursor-pointer flex flex-col justify-between shadow-xs ${
        selected
          ? "bg-slate-900 border-slate-900 text-white shadow-sm"
          : "bg-white border-slate-200 hover:border-slate-300 text-slate-700"
      }`}
    >
      <div className="flex justify-between items-start">
        <span className="font-black text-xs truncate max-w-[170px]">
          {conversation.recipientName}
        </span>
        <span className={`text-[10px] font-mono ${selected ? "text-slate-300" : "text-slate-400"}`}>
          {conversation.recipientPhone}
        </span>
      </div>
      <div className={`text-xs mt-1.5 line-clamp-1 ${selected ? "text-slate-200" : "text-slate-500"}`}>
        {conversation.lastMessageContent}
      </div>
      <div className="flex justify-between items-center mt-2 pt-1 border-t border-dashed border-slate-500/10 text-[9px]">
        <span className={selected ? "text-slate-300 font-mono" : "text-slate-400 font-mono"}>
          Atividade: {new Date(conversation.lastMessageTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>
        {conversation.unreadCount > 0 && (
          <span className="bg-emerald-500 text-white rounded-full px-1.5 py-0.5 font-bold">
            {conversation.unreadCount} nova{conversation.unreadCount > 1 ? "s" : ""}
          </span>
        )}
      </div>
    </button>
  );
}
