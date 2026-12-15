import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Bot, RotateCcw, Send, X } from 'lucide-react';
import { UILanguage } from '../types/volunteer.ts';
import { apiService } from '../services/apiService.ts';

interface ChatEntry {
  id: string;
  role: 'user' | 'model';
  text: string;
}

const QUICK_PROMPTS = {
  en: [
    'Where is the project located and what are the mission dates?',
    'What are the rules for joining or canceling a shift?',
    'What should I bring and do when I arrive at Mahosot Hospital?',
    'How do Registration Day roles and certificates work?',
  ],
  lo: [
    'ໂຄງການຈັດຂຶ້ນຢູ່ໃສ ແລະ ວັນທີເທົ່າໃດ?',
    'ກົດລະບຽບການເຂົ້າຮ່ວມ ຫຼື ຍົກເລີກຮອບອາສາມີຫຍັງແດ່?',
    'ເມື່ອໄປຮອດໂຮງໝໍມະໂຫສົດ ຕ້ອງກຽມ ແລະ ເຮັດຫຍັງແດ່?',
    'ໜ້າວຽກມື້ລົງທະບຽນ ແລະ ໃບຢັ້ງຢືນອາສາຕ້ອງເຮັດແນວໃດ?',
  ],
};

interface SupportChatbotProps {
  lang: UILanguage;
}

export const SupportChatbot: React.FC<SupportChatbotProps> = ({ lang }) => {
  const welcomeMessage: ChatEntry = useMemo(
    () => ({
      id: 'welcome',
      role: 'model',
      text:
        lang === 'lo'
          ? 'ສະບາຍດີ! ຂ້ອຍແມ່ນຜູ້ຊ່ວຍສະໜັບສະໜູນອາສາສະໝັກ Bridge the Gap (BtG) ລາວ. ຖາມໄດ້ທຸກເລື່ອງກ່ຽວກັບໂຄງການ, ຕາຕະລາງຮອບອາສາ, ຄູ່ມືອາສາ, ໜ້າວຽກມື້ລົງທະບຽນ, ໃບຢັ້ງຢືນ ຫຼື ການຕິດຕໍ່ຜູ້ນຳທີມ.'
          : 'Hello! I am the Bridge the Gap (BtG) Laos Volunteer Help Assistant. Ask me anything about the project, shift rules, guidelines, Registration Day roles, certificates, or team contacts.',
    }),
    [lang],
  );

  const [isOpen, setIsOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatEntry[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [isOpen, chatMessages, chatLoading]);

  const sendChatMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || chatLoading) return;

    const userMsg: ChatEntry = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatInput('');
    setChatError(null);
    setChatLoading(true);

    try {
      const { reply } = await apiService.askSupportChatbot({
        message: trimmed,
        history: chatMessages.map((m) => ({ role: m.role, text: m.text })),
        lang,
      });
      setChatMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: reply,
        },
      ]);
    } catch (err) {
      setChatError(
        err instanceof Error
          ? err.message
          : lang === 'lo'
            ? 'ບໍ່ສາມາດເຊື່ອມຕໍ່ກັບຜູ້ຊ່ວຍໄດ້ໃນຂະນະນີ້.'
            : 'Unable to reach the support assistant right now.',
      );
    } finally {
      setChatLoading(false);
    }
  };

  if (!isOpen) {
    return (
      <div className="fixed bottom-20 md:bottom-5 right-4 z-40">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label={
            lang === 'lo'
              ? 'ເປີດຜູ້ຊ່ວຍຕອບຄຳຖາມອາສາ'
              : 'Open Volunteer Help Chat'
          }
          className="inline-flex items-center gap-1.5 rounded-full border border-[#FB5A0A]/40 bg-white px-3.5 py-2 text-xs font-semibold text-[#111111] shadow-lg hover:border-[#FB5A0A] hover:bg-[#FCFCFA] transition-all"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FB5A0A] text-white shrink-0">
            <Bot className="h-3.5 w-3.5" />
          </span>
          <span>{lang === 'lo' ? 'ຜູ້ຊ່ວຍອາສາ' : 'Help Chat'}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label={
        lang === 'lo'
          ? 'ຜູ້ຊ່ວຍຕອບຄຳຖາມອາສາ'
          : 'Volunteer Help Assistant'
      }
      className="fixed bottom-20 md:bottom-5 right-4 z-50 w-[min(360px,calc(100vw-2rem))] rounded-2xl bg-white border border-neutral-200 shadow-2xl overflow-hidden flex flex-col"
    >
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-[#FCFCFA] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FB5A0A]/12 text-[#FB5A0A] shrink-0">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-[#111111] truncate">
              {lang === 'lo'
                ? 'ຜູ້ຊ່ວຍຕອບຄຳຖາມອາສາ'
                : 'Volunteer Help Assistant'}
            </h2>
            <p className="text-[10px] text-neutral-600 truncate">
              {lang === 'lo'
                ? 'ຖາມກ່ຽວກັບໂຄງການ, ຮອບອາສາ ແລະ ຄູ່ມື'
                : 'Project, shifts & guidelines Q&A'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {chatMessages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setChatMessages([]);
                setChatError(null);
              }}
              title={lang === 'lo' ? 'ເລີ່ມສົນທະນາໃໝ່' : 'Clear Chat'}
              aria-label={lang === 'lo' ? 'ເລີ່ມສົນທະນາໃໝ່' : 'Clear Chat'}
              className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-200/70 hover:text-[#111111] transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            title={lang === 'lo' ? 'ປິດ' : 'Close'}
            aria-label={lang === 'lo' ? 'ປິດ' : 'Close'}
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-200/70 hover:text-[#111111] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Quick Prompts (shown before conversation starts) */}
      {chatMessages.length === 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-neutral-100 bg-white px-3 py-2">
          {QUICK_PROMPTS[lang].map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={chatLoading}
              onClick={() => void sendChatMessage(prompt)}
              className="rounded-md border border-[#FB5A0A]/30 bg-[#FCFCFA] px-2 py-1 text-left text-[11px] font-medium text-[#111111] hover:bg-[#FB5A0A]/10 transition-colors disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Compact Chat Messages */}
      <div
        ref={chatScrollRef}
        className="h-[250px] overflow-y-auto bg-[#FCFCFA] p-3 space-y-2.5"
      >
        {[welcomeMessage, ...chatMessages].map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                  isUser
                    ? 'bg-[#111111] text-white rounded-br-sm'
                    : 'bg-white border border-neutral-200 text-[#111111] rounded-bl-sm shadow-2xs'
                }`}
              >
                {msg.text}
              </div>
            </div>
          );
        })}

        {chatLoading && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-sm border border-neutral-200 bg-white px-3 py-2 text-[11px] font-medium text-neutral-600">
              {lang === 'lo' ? 'ກຳລັງຄົ້ນຫາຄຳຕອບ...' : 'Thinking...'}
            </div>
          </div>
        )}
      </div>

      {chatError && (
        <div className="mx-3 mt-2 flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-800">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{chatError}</span>
        </div>
      )}

      {/* Compact Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendChatMessage(chatInput);
        }}
        className="flex items-center gap-1.5 border-t border-neutral-200 bg-white p-2.5"
      >
        <input
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          maxLength={1500}
          placeholder={
            lang === 'lo'
              ? 'ພິມຄຳຖາມຂອງທ່ານ...'
              : 'Type your question...'
          }
          className="flex-1 min-h-[36px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs text-[#111111] placeholder:text-neutral-400 focus:border-[#FB5A0A] focus:outline-none"
        />
        <button
          type="submit"
          disabled={chatLoading || !chatInput.trim()}
          aria-label={lang === 'lo' ? 'ສົ່ງ' : 'Send'}
          className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-[#FB5A0A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#E04D05] transition-colors disabled:opacity-50 shrink-0"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
};
