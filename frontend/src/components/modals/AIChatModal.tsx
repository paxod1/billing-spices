'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Square,
  X,
  Loader2,
  Trash2,
  UserCheck,
  CalendarDays,
} from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { Dropdown } from '@/components/ui/Dropdown';

type PreferredLanguage = 'auto' | 'en' | 'ml';

interface AssistantHighlight {
  label: string;
  value: string;
  tone?: 'green' | 'amber' | 'rose' | 'blue' | 'slate';
}

interface AssistantTable {
  title: string;
  columns: string[];
  rows: string[][];
}

interface AssistantApiResponse {
  language: 'en' | 'ml';
  intent: string;
  periodLabel: string;
  workspaceRole?: string;
  workspaceLabel?: string;
  reply: string;
  speechText: string;
  highlights: AssistantHighlight[];
  table?: AssistantTable;
  secondaryTable?: AssistantTable;
  suggestions: string[];
}

interface MonthOption {
  value: string;
  label: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language?: 'en' | 'ml';
  periodLabel?: string;
  speechText?: string;
  highlights?: AssistantHighlight[];
  table?: AssistantTable;
  secondaryTable?: AssistantTable;
  suggestions?: string[];
  timestamp: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionResultEvent {
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

const MENU_QUICK_ACTIONS: Array<{
  id: string;
  labelEn: string;
  labelMl: string;
  queryEn: string;
  queryMl: string;
}> = [
  {
    id: 'ALL',
    labelEn: 'All Monthly Data',
    labelMl: 'എല്ലാ മാസ വിവരങ്ങളും',
    queryEn: 'Give me all menus summary with month-wise data',
    queryMl: 'എല്ലാ ഡാറ്റയും മാസം തോറും കാണിക്കൂ',
  },
  {
    id: 'FUNDS',
    labelEn: 'Customer & Supplier Funds',
    labelMl: 'കസ്റ്റമർ & സപ്ലയർ ഫണ്ട്',
    queryEn: 'Show customer funds, supplier funds and pending dues',
    queryMl: 'കസ്റ്റമർ സപ്ലയർ ഫണ്ടുകളും പെൻഡിംഗും കാണിക്കൂ',
  },
  {
    id: 'SALES',
    labelEn: 'Total Sales & Qty',
    labelMl: 'സെയിൽസ് & അളവ്',
    queryEn: 'Show total sales with date, quantity and customer details',
    queryMl: 'ആകെ സെയിൽസ്, തീയതി, അളവ്, കസ്റ്റമർ വിവരങ്ങൾ',
  },
  {
    id: 'PURCHASES',
    labelEn: 'Purchases',
    labelMl: 'പർച്ചേസ്',
    queryEn: 'Show purchases with supplier, quantity and balance due',
    queryMl: 'പർച്ചേസ് വിവരങ്ങളും അളവും ബാക്കിയും കാണിക്കൂ',
  },
  {
    id: 'STOCK',
    labelEn: 'Stock & Avg Rate',
    labelMl: 'സ്റ്റോക്ക് & ശരാശരി വില',
    queryEn: 'Show spice stock quantities and average rates',
    queryMl: 'സ്റ്റോക്ക് അളവും ശരാശരി നിരക്കും കാണിക്കൂ',
  },
  {
    id: 'EXPENSES',
    labelEn: 'Expenses',
    labelMl: 'ചെലവുകൾ',
    queryEn: 'Show operating expenses breakdown',
    queryMl: 'ബിസിനസ്സ് ചെലവുകൾ കാണിക്കൂ',
  },
  {
    id: 'DRAWINGS',
    labelEn: 'Drawings & Partners',
    labelMl: 'ഡ്രോയിംഗ്സ് & പാർട്ണർ',
    queryEn: 'Show partner drawings with reasons',
    queryMl: 'പാർട്ണർ വിത്ഡ്രോവലും കാരണവും കാണിക്കൂ',
  },
  {
    id: 'PROFIT',
    labelEn: 'Profit & Loss',
    labelMl: 'ലാഭനഷ്ടം',
    queryEn: 'Show Profit & Loss statement with monthly breakdown',
    queryMl: 'ലാഭനഷ്ട കണക്കും മാസം തോറുമുള്ള ലാഭവും',
  },
  {
    id: 'CASH',
    labelEn: 'Cash & Capital',
    labelMl: 'ക്യാഷ് & മൂലധനം',
    queryEn: 'Show Cash in Hand, Bank and Total Capital breakdown',
    queryMl: 'ക്യാഷ് ഇൻ ഹാൻഡ്, ബാങ്ക്, ആകെ മൂലധനം കാണിക്കൂ',
  },
  {
    id: 'TRIAL',
    labelEn: 'Trial Balance',
    labelMl: 'ട്രയൽ ബാലൻസ്',
    queryEn: 'Show Trial Balance accounts',
    queryMl: 'ട്രയൽ ബാലൻസ് വിവരങ്ങൾ കാണിക്കൂ',
  },
  {
    id: 'JOURNAL',
    labelEn: 'Journal Entries',
    labelMl: 'ജേണൽ എൻട്രികൾ',
    queryEn: 'Show Journal Entries',
    queryMl: 'ജേണൽ എൻട്രികൾ കാണിക്കൂ',
  },
];

const TONE_CLASSES: Record<string, string> = {
  green: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  amber: 'bg-amber-50 border-amber-200 text-amber-800',
  rose: 'bg-rose-50 border-rose-200 text-rose-800',
  blue: 'bg-sky-50 border-sky-200 text-sky-800',
  slate: 'bg-slate-50 border-slate-200 text-slate-800',
};

function splitIntoSpeechChunks(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawParts = cleaned.split(/(?<=[.!?।])\s+/);
  const chunks: string[] = [];
  let buffer = '';
  for (const part of rawParts) {
    if ((buffer + ' ' + part).trim().length > 180) {
      if (buffer.trim()) chunks.push(buffer.trim());
      buffer = part;
    } else {
      buffer = buffer ? `${buffer} ${part}` : part;
    }
  }
  if (buffer.trim()) chunks.push(buffer.trim());
  return chunks;
}

function buildWelcomeMessage(brandName: string, panelLabel: string): ChatMessage {
  return {
    id: 'welcome',
    role: 'assistant',
    language: 'en',
    text: `Hi! I'm Nihal, your Senior Accounts & Operations Assistant for ${brandName} (${panelLabel}).\nAll answers here use ONLY ${panelLabel} data:\n• Supplier & Customer Funds, Advances, and Pending Dues\n• Total Sales, Purchases, Dates, Quantities & Customer Details\n• Spice Inventory Stock & Average Rates\n• Expenses, Partner Drawings with Reasons, Profit & Loss, Cash & Capital, Trial Balance & Journal.\n\nമലയാളത്തിലും ഇംഗ്ലീഷിലും ടൈപ്പ് ചെയ്യുകയോ മൈക്ക് അമർത്തി സംസാരിക്കുകയോ ചെയ്യാം.`,
    speechText: `Hi, I am Nihal, your accounts assistant for ${brandName} ${panelLabel}. Ask me in English or Malayalam about customer and supplier funds, pending payments, total sales, stock average rates, partner drawings, or monthly profit.`,
    suggestions: [
      'Give me full month-wise business report',
      'Customer & Supplier funds and pending dues',
      'Show stock quantity & average rates',
      'പാർട്ണർ വിത്ഡ്രോവലും കാരണവും കാണിക്കൂ',
    ],
    timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
  };
}

export function AIChatModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { brand, company, user, refreshTick, showToast } = useApp();
  const brandName = company?.companyName || brand.companyName;
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const panelLabel = isSuperAdmin ? 'Super Admin Panel' : 'Admin Panel';

  const [preferredLang, setPreferredLang] = useState<PreferredLanguage>('auto');
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [months, setMonths] = useState<MonthOption[]>([]);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listeningLang, setListeningLang] = useState<'en' | 'ml' | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    buildWelcomeMessage(brandName, panelLabel),
  ]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Reset AI chat context whenever active workspace user changes
  useEffect(() => {
    stopSpeaking();
    stopListening();
    setSelectedMonth('ALL');
    setMonths([]);
    setInput('');
    setMessages([buildWelcomeMessage(brandName, panelLabel)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (!open || !user) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
    apiGet<MonthOption[]>('/api/ai/months')
      .then(setMonths)
      .catch(() => {});

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, user?.id, refreshTick, user]);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    if (!open) {
      stopSpeaking();
      stopListening();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
  };

  const speakText = (text: string, lang: 'en' | 'ml', msgId: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      showToast('Voice playback is not supported in this browser.', 'error');
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();

    const chunks = splitIntoSpeechChunks(text);
    if (chunks.length === 0) return;

    const voices = synth.getVoices();
    const targetPrefix = lang === 'ml' ? 'ml' : 'en';
    const preferredVoice =
      voices.find((v) => v.lang.toLowerCase() === (lang === 'ml' ? 'ml-in' : 'en-in')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix)) ||
      null;

    setSpeakingMsgId(msgId);
    chunks.forEach((chunk, idx) => {
      const utter = new SpeechSynthesisUtterance(chunk);
      utter.lang = lang === 'ml' ? 'ml-IN' : 'en-IN';
      if (preferredVoice) utter.voice = preferredVoice;
      utter.rate = lang === 'ml' ? 0.95 : 1.0;
      if (idx === chunks.length - 1) {
        utter.onend = () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
        utter.onerror = () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
      }
      synth.speak(utter);
    });
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setListeningLang(null);
  };

  const sendMessage = async (rawText: string, forceLang?: PreferredLanguage) => {
    const clean = rawText.trim();
    if (!clean) {
      showToast('Please type or speak a question for Nihal.', 'error');
      return;
    }
    if (loading) return;

    stopSpeaking();
    const effectiveLang = forceLang || preferredLang;
    const nowTime = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      timestamp: nowTime,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await apiPost<AssistantApiResponse>('/api/ai/chat', {
        message: clean,
        language: effectiveLang,
        month: selectedMonth,
      });

      if (res.workspaceRole && user?.role && res.workspaceRole !== user.role) {
        showToast('Session workspace mismatch detected. Please re-login cleanly.', 'error');
        return;
      }

      const botId = `a-${Date.now()}`;
      const botMsg: ChatMessage = {
        id: botId,
        role: 'assistant',
        text: res.reply,
        language: res.language,
        periodLabel: res.periodLabel,
        speechText: res.speechText,
        highlights: res.highlights,
        table: res.table,
        secondaryTable: res.secondaryTable,
        suggestions: res.suggestions,
        timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, botMsg]);

      if (autoSpeak && res.speechText) {
        speakText(res.speechText, res.language, botId);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to get AI response';
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const startVoiceInput = (lang: 'en' | 'ml') => {
    if (listeningLang === lang) {
      stopListening();
      return;
    }
    stopListening();
    stopSpeaking();

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      showToast(
        'Voice input requires Chrome or Microsoft Edge with microphone permission.',
        'error'
      );
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = lang === 'ml' ? 'ml-IN' : 'en-IN';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      let finalTranscript = '';

      recognition.onstart = () => {
        setListeningLang(lang);
      };

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i];
          if (item.isFinal) {
            finalTranscript += item[0].transcript + ' ';
          } else {
            interim += item[0].transcript;
          }
        }
        const combined = (finalTranscript + interim).trim();
        setInput(combined);
      };

      recognition.onerror = (event) => {
        const errCode = event.error || 'unknown';
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          showToast('Microphone permission denied. Please allow microphone access.', 'error');
        } else if (errCode === 'no-speech') {
          showToast(
            lang === 'ml'
              ? 'ശബ്ദം കേട്ടില്ല — വീണ്ടും മൈക്ക് അമർത്തി സംസാരിക്കൂ.'
              : 'No speech detected — please try speaking again.',
            'error'
          );
        } else if (errCode !== 'aborted') {
          showToast(`Voice recognition error: ${errCode}`, 'error');
        }
        setListeningLang(null);
      };

      recognition.onend = () => {
        setListeningLang(null);
        recognitionRef.current = null;
        const spoken = finalTranscript.trim();
        if (spoken) {
          sendMessage(spoken, preferredLang === 'auto' ? lang : preferredLang);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start voice recognition', 'error');
      setListeningLang(null);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[75] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[88vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Human Employee Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="relative w-10 h-10 rounded-full bg-[#689D4B] text-white flex items-center justify-center shadow-2xs font-bold text-sm">
              <UserCheck className="w-5 h-5" />
              <span
                className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-white"
                title="Online"
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Nihal — {brandName} Accounts Assistant
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    isSuperAdmin
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}
                >
                  {isSuperAdmin ? 'Super Admin Data Only' : 'Admin Data Only'}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F4F9F1] text-[#43682F] border border-[#C9E2BA]">
                  Online • English &amp; മലയാളം
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Isolated to {panelLabel}: Funds, Pending, Sales, Purchases, Stock Avg Rates, Expenses, Drawings &amp; Reports
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month Selector */}
            <div className="flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-slate-500" />
              <Dropdown
                className="w-40"
                buttonClassName="py-1 text-xs"
                searchable={false}
                value={selectedMonth}
                onChange={setSelectedMonth}
                options={[
                  { value: 'ALL', label: 'All Months' },
                  ...months.map((m) => ({ value: m.value, label: m.label })),
                ]}
              />
            </div>

            {/* Language Switcher */}
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
              {[
                { id: 'auto', label: 'Auto' },
                { id: 'en', label: 'English' },
                { id: 'ml', label: 'മലയാളം' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreferredLang(opt.id as PreferredLanguage)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                    preferredLang === opt.id
                      ? 'bg-[#689D4B] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Auto-Speak Toggle */}
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((v) => !v);
              }}
              title={autoSpeak ? 'Mute automatic voice answers' : 'Enable automatic voice answers'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                autoSpeak
                  ? 'bg-[#F4F9F1] border-[#C9E2BA] text-[#43682F]'
                  : 'bg-white border-slate-300 text-slate-500'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {autoSpeak ? 'Voice On' : 'Muted'}
            </button>

            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                setMessages((prev) => prev.slice(0, 1));
              }}
              title="Clear chat history"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Assistant"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* All Menus Quick Action Strip */}
        <div className="px-4 py-2 border-b border-slate-200 bg-white flex items-center gap-1.5 overflow-x-auto shrink-0">
          {MENU_QUICK_ACTIONS.map((item) => {
            const isMl = preferredLang === 'ml';
            return (
              <button
                key={item.id}
                type="button"
                disabled={loading}
                onClick={() => sendMessage(isMl ? item.queryMl : item.queryEn)}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-50 hover:bg-[#F4F9F1] text-slate-700 hover:text-[#43682F] border border-slate-200 hover:border-[#C9E2BA] whitespace-nowrap transition-colors disabled:opacity-50"
              >
                {isMl ? item.labelMl : item.labelEn}
              </button>
            );
          })}
        </div>

        {/* Chat Stream */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#F8FAFC]">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div className="flex items-end gap-2 max-w-[94%]">
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-full bg-[#689D4B] text-white flex items-center justify-center text-[11px] font-bold shrink-0 mb-1">
                    N
                  </div>
                )}
                <div
                  className={`rounded-2xl px-4 py-3 text-sm shadow-2xs ${
                    msg.role === 'user'
                      ? 'bg-[#689D4B] text-white rounded-br-sm'
                      : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm space-y-3'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-semibold text-[#43682F]">Nihal • Accounts Team</span>
                      {msg.periodLabel && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                          {msg.periodLabel}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="whitespace-pre-line leading-relaxed">{msg.text}</div>

                  {/* Highlights */}
                  {msg.highlights && msg.highlights.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {msg.highlights.map((h, i) => (
                        <div
                          key={i}
                          className={`px-3 py-1.5 rounded-lg border text-xs ${
                            TONE_CLASSES[h.tone || 'slate'] || TONE_CLASSES.slate
                          }`}
                        >
                          <div className="text-[10px] font-semibold uppercase tracking-wide opacity-80">
                            {h.label}
                          </div>
                          <div className="text-sm font-bold tabular-nums">{h.value}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Primary Table */}
                  {msg.table && msg.table.rows.length > 0 && (
                    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                        {msg.table.title}
                      </div>
                      <div className="overflow-x-auto max-h-60">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600 sticky top-0">
                            <tr>
                              {msg.table.columns.map((col, ci) => (
                                <th key={ci} className="text-left px-3 py-2 font-semibold whitespace-nowrap">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {msg.table.rows.map((row, ri) => (
                              <tr key={ri} className="hover:bg-slate-50/70">
                                {row.map((cell, ci) => (
                                  <td key={ci} className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Secondary Table */}
                  {msg.secondaryTable && msg.secondaryTable.rows.length > 0 && (
                    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                        {msg.secondaryTable.title}
                      </div>
                      <div className="overflow-x-auto max-h-60">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-600 sticky top-0">
                            <tr>
                              {msg.secondaryTable.columns.map((col, ci) => (
                                <th key={ci} className="text-left px-3 py-2 font-semibold whitespace-nowrap">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {msg.secondaryTable.rows.map((row, ri) => (
                              <tr key={ri} className="hover:bg-slate-50/70">
                                {row.map((cell, ci) => (
                                  <td key={ci} className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Assistant Controls + Suggestions */}
                  {msg.role === 'assistant' && (
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
                      <div className="flex flex-wrap gap-1.5">
                        {msg.suggestions?.map((sug, si) => (
                          <button
                            key={si}
                            type="button"
                            onClick={() => sendMessage(sug)}
                            disabled={loading}
                            className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F4F9F1] text-[#43682F] border border-[#C9E2BA] hover:bg-[#E5F1DE] transition-colors disabled:opacity-50"
                          >
                            {sug}
                          </button>
                        ))}
                      </div>

                      {msg.speechText && (
                        <button
                          type="button"
                          onClick={() =>
                            speakingMsgId === msg.id
                              ? stopSpeaking()
                              : speakText(msg.speechText!, msg.language || 'en', msg.id)
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors shrink-0 ${
                            speakingMsgId === msg.id
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {speakingMsgId === msg.id ? (
                            <>
                              <Square className="w-3 h-3" /> Stop
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3 h-3 text-[#689D4B]" />{' '}
                              {msg.language === 'ml' ? 'കേൾക്കുക' : 'Speak'}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <span className="text-[10px] text-slate-400 mt-1 px-9">{msg.timestamp}</span>
            </div>
          ))}

          {loading && (
            <div className="flex items-start gap-2">
              <div className="w-7 h-7 rounded-full bg-[#689D4B] text-white flex items-center justify-center text-[11px] font-bold shrink-0">
                N
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-4 py-3 text-xs font-medium text-slate-500 flex items-center gap-2 shadow-2xs">
                <Loader2 className="w-4 h-4 animate-spin text-[#689D4B]" />
                Nihal is checking our books &amp; preparing the report...
              </div>
            </div>
          )}
          <div ref={scrollBottomRef} />
        </div>

        {/* Listening Indicator */}
        {listeningLang && (
          <div className="px-5 py-2 bg-[#F4F9F1] border-t border-[#C9E2BA] flex items-center justify-between text-xs text-[#375328] font-semibold shrink-0">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
              {listeningLang === 'ml'
                ? 'മലയാളത്തിൽ സംസാരിക്കൂ (Listening in Malayalam ml-IN)...'
                : 'Speak now in English (Listening in en-IN)...'}
            </div>
            <button
              type="button"
              onClick={stopListening}
              className="px-2.5 py-1 rounded bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-[11px]"
            >
              Stop Mic
            </button>
          </div>
        )}

        {/* Composer */}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="p-3.5 border-t border-slate-200 bg-white flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              preferredLang === 'ml'
                ? 'നിഹാലിനോട് മലയാളത്തിൽ ചോദിക്കൂ... (ഉദാ: എല്ലാ ഡാറ്റയും, ഫണ്ട്, സ്റ്റോക്ക് ശരാശരി വില, സെയിൽസ്)'
                : 'Ask Nihal in English or Malayalam (e.g. supplier/customer funds, total sales, stock avg rate, monthly data)...'
            }
            className="flex-1 min-w-[200px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => startVoiceInput('en')}
              title="Speak in English (en-IN)"
              className={`inline-flex items-center gap-1 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                listeningLang === 'en'
                  ? 'bg-rose-600 text-white border-rose-700'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300'
              }`}
            >
              {listeningLang === 'en' ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-[#689D4B]" />}
              EN
            </button>

            <button
              type="button"
              onClick={() => startVoiceInput('ml')}
              title="മലയാളത്തിൽ സംസാരിക്കുക (Speak Malayalam ml-IN)"
              className={`inline-flex items-center gap-1 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                listeningLang === 'ml'
                  ? 'bg-rose-600 text-white border-rose-700'
                  : 'bg-[#F4F9F1] hover:bg-[#E5F1DE] text-[#43682F] border-[#C9E2BA]'
              }`}
            >
              {listeningLang === 'ml' ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-[#689D4B]" />}
              മലയാളം
            </button>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-[#689D4B] hover:bg-[#55843B] text-white shadow-2xs disabled:opacity-50 transition-colors"
            >
              <Send className="w-4 h-4" /> Send
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
