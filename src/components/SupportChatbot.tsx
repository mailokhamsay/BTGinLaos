import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Bot, RotateCcw, Send } from 'lucide-react';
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
          : 'Hello! I am the Bridge the Gap (BtG) Laos Volunteer Help & Support Assistant. Ask me anything about the project, volunteering rules, shifts, guidelines, Registration Day roles, certificates, or team contacts.',
    }),
    [lang],
  );

  const [chatMessages, setChatMessages] = useState<ChatEntry[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, chatLoading]);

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

  return (
    <section className="rounded-2xl bg-white border border-neutral-200 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FB5A0A]/12 text-[#FB5A0A] shrink-0">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#111111]">
              {lang === 'lo'
                ? 'ຜູ້ຊ່ວຍຕອບຄຳຖາມ ແລະ ຊ່ວຍເຫຼືອອາສາ'
                : 'Project, Volunteer & Guidelines Help Assistant'}
            </h2>
            <p className="mt-0.5 text-sm text-neutral-700">
              {lang === 'lo'
                ? 'ສອບຖາມຂໍ້ມູນກ່ຽວກັບໂຄງການ, ການລົງທະບຽນຮອບອາສາ, ຄູ່ມືອາສາ, ໜ້າວຽກ ແລະ ການຊ່ວຍເຫຼືອໄດ້ທັນທີ.'
                : 'Ask questions anytime about the Mahosot Hospital project, shift rules, volunteer guidelines, and support.'}
            </p>
          </div>
        </div>

        {chatMessages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setChatMessages([]);
              setChatError(null);
            }}
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#111111] hover:bg-[#FCFCFA] shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {lang === 'lo' ? 'ເລີ່ມສົນທະນາໃໝ່' : 'Clear Chat'}
          </button>
        )}
      </div>

      {/* Quick Question Chips */}
      <div className="mt-4 flex flex-wrap gap-2">
        {QUICK_PROMPTS[lang].map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={chatLoading}
            onClick={() => void sendChatMessage(prompt)}
            className="rounded-lg border border-[#FB5A0A]/30 bg-[#FCFCFA] px-3 py-1.5 text-left text-xs font-medium text-[#111111] hover:bg-[#FB5A0A]/10 transition-colors disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Chat Messages */}
      <div
        ref={chatScrollRef}
        className="mt-4 h-[340px] overflow-y-auto rounded-xl border border-neutral-200 bg-[#FCFCFA] p-4 space-y-3"
      >
        {[welcomeMessage, ...chatMessages].map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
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
            <div className="rounded-2xl rounded-bl-sm border border-neutral-200 bg-white px-4 py-2.5 text-xs font-medium text-neutral-600">
              {lang === 'lo' ? 'ກຳລັງຄົ້ນຫາຄຳຕອບ...' : 'Thinking...'}
            </div>
          </div>
        )}
      </div>

      {chatError && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{chatError}</span>
        </div>
      )}

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendChatMessage(chatInput);
        }}
        className="mt-3 flex items-center gap-2"
      >
        <input
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          maxLength={1500}
          placeholder={
            lang === 'lo'
              ? 'ພິມຄຳຖາມກ່ຽວກັບໂຄງການ, ການອາສາ ຫຼື ຄູ່ມືອາສາ...'
              : 'Ask about the project, shifts, guidelines, or volunteer support...'
          }
          className="flex-1 min-h-[44px] rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm text-[#111111] placeholder:text-neutral-400 focus:border-[#FB5A0A] focus:outline-none"
        />
        <button
          type="submit"
          disabled={chatLoading || !chatInput.trim()}
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#FB5A0A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#E04D05] transition-colors disabled:opacity-50 shrink-0"
        >
          <Send className="h-4 w-4" />
          <span>{lang === 'lo' ? 'ສົ່ງ' : 'Send'}</span>
        </button>
      </form>
    </section>
  );
};
