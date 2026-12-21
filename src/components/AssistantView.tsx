import { useState, type FormEvent } from 'react';
import { Loader2, Send, Shield } from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LanguageCode } from '../lib/domain.ts';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

const STARTER_PROMPTS: Record<LanguageCode, string[]> = {
  en: [
    'How do I tell if a UPI collect request is a scam?',
    'A recruiter asked for a refundable task deposit on WhatsApp.',
    'What should I do immediately after clicking a phishing link?',
  ],
  hi: [
    'मुझे कैसे पता चलेगा कि UPI रिक्वेस्ट स्कैम है?',
    'WhatsApp पर नौकरी के नाम पर पैसे मांगे जा रहे हैं।',
    'अगर मैंने संदिग्ध लिंक पर क्लिक कर दिया हो तो तुरंत क्या करूँ?',
  ],
  gu: [
    'UPI કલેક્ટ રિક્વેસ્ટ સ્કેમ છે કે નહીં તે કેવી રીતે ઓળખવું?',
    'WhatsApp પર નોકરીના નામે ડિપોઝિટ માંગી રહ્યા છે.',
    'શંકાસ્પદ લિંક પર ક્લિક થઈ જાય તો તરત શું કરવું?',
  ],
};

export function AssistantView({
  language,
  onLanguageChange,
}: {
  language: LanguageCode;
  onLanguageChange: (lang: LanguageCode) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const nextHistory: ChatMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setError(null);
    setSending(true);

    try {
      const resp = await authFetch('/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          language,
          messages: nextHistory,
        }),
      });
      const json = await readJsonResponse<any>(resp);
      if (!resp.ok) throw new Error(json.error || 'Could not reach assistant.');
      setMessages([...nextHistory, { role: 'assistant', content: json.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="glass-surface rounded-xl flex flex-col h-[calc(100vh-11rem)] min-h-[520px] overflow-hidden">
      {/* Assistant Header */}
      <div className="px-6 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Shield className="w-5 h-5 text-cyan-400 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-white">AI Security Assistant</h2>
            <p className="text-xs text-slate-400">
              Explains red flags and safety steps. Never guarantees a link is safe without evidence.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#080f20] border border-slate-800 rounded-lg">
          {[
            { code: 'en', label: 'English' },
            { code: 'hi', label: 'हिन्दी' },
            { code: 'gu', label: 'ગુજરાતી' },
          ].map((lang) => (
            <button
              key={lang.code}
              type="button"
              onClick={() => onLanguageChange(lang.code as LanguageCode)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                language === lang.code ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {lang.label}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation Feed */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-5">
            <div className="space-y-2">
              <p className="text-base font-semibold text-white">Ask about any suspicious message or cyber threat</p>
              <p className="text-xs text-slate-400 leading-relaxed">
                Paste suspicious texts, describe an unexpected payment request, or ask how to secure your account. Please avoid sharing real passwords, OTPs, or card numbers.
              </p>
            </div>
            <div className="w-full space-y-2">
              {STARTER_PROMPTS[language].map((prompt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="w-full text-left px-4 py-3 rounded-lg bg-[#080f20] hover:bg-slate-800/80 border border-slate-800 text-xs text-slate-200 transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, i) => (
            <div
              key={i}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#080f20] border border-slate-800 text-slate-200'
                }`}
              >
                {msg.content}
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="px-4 py-3 rounded-xl bg-[#080f20] border border-slate-800 text-xs text-slate-400 inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
              Analyzing your question…
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form onSubmit={handleSubmit} className="p-4 border-t border-slate-800/80 bg-[#080f20]/70 flex gap-3">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            language === 'hi'
              ? 'कोई संदिग्ध संदेश या प्रश्न लिखें...'
              : language === 'gu'
                ? 'કોઈ શંકાસ્પદ સંદેશ અથવા પ્રશ્ન લખો...'
                : 'Paste a suspicious message or ask a security question...'
          }
          className="flex-1 px-4 py-2.5 rounded-lg bg-[#050914] border border-slate-700 focus:border-cyan-400 focus:outline-none text-sm text-white placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors disabled:opacity-60 inline-flex items-center gap-2 cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
