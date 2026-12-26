"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";

interface VoiceControlsProps {
  language: "en" | "hinglish" | "hi";
  onTranscript: (text: string) => void;
  speakEnabled: boolean;
  onToggleSpeak: () => void;
}

export function speakText(text: string, language: "en" | "hinglish" | "hi", enabled: boolean) {
  if (!enabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const cleaned = text.replace(/[*_`#•⚠️]/g, "").slice(0, 450);
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = language === "hi" ? "hi-IN" : "en-IN";
    utter.rate = 1.03;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore browser TTS errors gracefully
  }
}

export function VoiceControls({
  language,
  onTranscript,
  speakEnabled,
  onToggleSpeak,
}: VoiceControlsProps) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) setSupported(false);
    return () => {
      recognitionRef.current?.stop?.();
    };
  }, []);

  function toggleListen() {
    setError(null);
    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError("Speech recognition unavailable in this browser. Type or use Chrome.");
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = language === "hi" ? "hi-IN" : "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript ?? "";
        if (transcript.trim()) {
          // Always populate editable input — NEVER auto-place an order from voice!
          onTranscript(transcript.trim());
        }
      };
      rec.onerror = (ev: any) => {
        const msg =
          ev.error === "not-allowed"
            ? "Microphone permission denied."
            : ev.error === "no-speech"
            ? "No speech detected — please try again."
            : `Voice error: ${ev.error}`;
        setError(msg);
        setListening(false);
      };
      rec.onend = () => setListening(false);

      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setError("Unable to access microphone.");
      setListening(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={toggleListen}
        disabled={!supported}
        title={
          supported
            ? "Voice input (editable transcript; explicit confirmation still required to order)"
            : "Voice input not supported in this browser"
        }
        className={`flex h-10 w-10 items-center justify-center rounded-xl border transition ${
          listening
            ? "animate-pulse border-red-400 bg-red-50 text-red-600"
            : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
        } disabled:opacity-40`}
        aria-label={listening ? "Stop voice input" : "Start voice input"}
      >
        {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={() => {
          if (speakEnabled && typeof window !== "undefined") window.speechSynthesis?.cancel();
          onToggleSpeak();
        }}
        title={speakEnabled ? "Mute Genie voice replies" : "Speak Genie replies"}
        className={`flex h-10 w-10 items-center justify-center rounded-xl border transition ${
          speakEnabled
            ? "border-brand-500/40 bg-brand-50 text-brand-600"
            : "border-stone-200 bg-white text-stone-500 hover:bg-stone-50"
        }`}
        aria-label={speakEnabled ? "Mute replies" : "Unmute replies"}
      >
        {speakEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
      </button>
      {error && <span className="max-w-[160px] text-[11px] text-red-600">{error}</span>}
    </div>
  );
}
