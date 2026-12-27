'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Square,
  X,
  Sparkles,
  Loader2,
  Trash2,
} from 'lucide-react';
import { apiPost } from '@/lib/api';
import { useApp } from '@/context/AppContext';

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
  reply: string;
  speechText: string;
  highlights: AssistantHighlight[];
  table?: AssistantTable;
  secondaryTable?: AssistantTable;
  suggestions: string[];
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language?: 'en' | 'ml';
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

const WELCOME_SUGGESTIONS_EN = [
  'Show pending customer & supplier payments',
  'Show partner drawings with reasons',
  'What is our profit this month?',
  'Show sales with date, qty & customer',
];

const WELCOME_SUGGESTIONS_ML = [
  'പെൻഡിംഗ് പേയ്‌മെന്റുകൾ എത്രയുണ്ട്?',
  'പാർട്ണർ വിത്ഡ്രോവലും കാരണവും കാണിക്കൂ',
  'ഈ മാസത്തെ ലാഭം എത്രയാണ്?',
  'സെയിൽസ്, അളവ്, കസ്റ്റമർ വിവരങ്ങൾ',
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

export function AIChatModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { brand, company, showToast } = useApp();
  const brandName = company?.companyName || brand.companyName;

  const [preferredLang, setPreferredLang] = useState<PreferredLanguage>('auto');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listeningLang, setListeningLang] = useState<'en' | 'ml' | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      language: 'en',
      text: `Hello! I am your ${brandName} AI Business Assistant.\nAsk me in English or Malayalam (type or speak via mic) about:\n• Pending Customer & Supplier Payments\n• Partner Withdrawals (Drawings) & Reasons\n• Profit & Expenses Summary\n• Sales by Date, Spice Quantity & Customer\n\nമലയാളത്തിലും ഇംഗ്ലീഷിലും ചോദിക്കാം — ടൈപ്പ് ചെയ്യുകയോ മൈക്ക് ബട്ടൺ അമർത്തി സംസാരിക്കുകയോ ചെയ്യൂ.`,
      speechText: `Hello! I am your ${brandName} AI Assistant. Ask me in English or Malayalam about pending payments, partner drawings with reasons, profit, or sales details.`,
      suggestions: [...WELCOME_SUGGESTIONS_EN.slice(0, 2), ...WELCOME_SUGGESTIONS_ML.slice(0, 2)],
      timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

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
      showToast('Please type or speak a question for the AI assistant.', 'error');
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
      });

      const botId = `a-${Date.now()}`;
      const botMsg: ChatMessage = {
        id: botId,
        role: 'assistant',
        text: res.reply,
        language: res.language,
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
        className="w-full max-w-4xl h-[86vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#689D4B] text-white flex items-center justify-center shadow-2xs">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  {brandName} AI Voice &amp; Data Assistant
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F4F9F1] text-[#43682F] border border-[#C9E2BA]">
                  <Sparkles className="w-3 h-3" /> English &amp; മലയാളം
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Pending payments, partner drawings &amp; reasons, profit, and sales by date &amp; customer
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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

        {/* Chat Stream */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#F8FAFC]">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm shadow-2xs ${
                  msg.role === 'user'
                    ? 'bg-[#689D4B] text-white rounded-br-sm'
                    : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm space-y-3'
                }`}
              >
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
              <span className="text-[10px] text-slate-400 mt-1 px-1">{msg.timestamp}</span>
            </div>
          ))}

          {loading && (
            <div className="flex items-start">
              <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-sm px-4 py-3 text-xs font-medium text-slate-500 flex items-center gap-2 shadow-2xs">
                <Loader2 className="w-4 h-4 animate-spin text-[#689D4B]" />
                Searching live ledger &amp; preparing answer...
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
                ? 'മലയാളത്തിൽ ചോദിക്കൂ... (ഉദാ: പെൻഡിംഗ് പേയ്‌മെന്റ്, ലാഭം, വിത്ഡ്രോവൽ)'
                : 'Ask in English or Malayalam (e.g. pending payments, partner drawings & reason, profit, sales)...'
            }
            className="flex-1 min-w-[200px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#689D4B]/30 focus:border-[#689D4B]"
          />

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Speak English Mic */}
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

            {/* Speak Malayalam Mic */}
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
