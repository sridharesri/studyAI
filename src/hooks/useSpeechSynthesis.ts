import { useCallback, useEffect, useState } from 'react';

export function useSpeechSynthesis() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [rate, setRate] = useState(1.0);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    if (!supported) return;
    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      setVoices(available);
      if (available.length > 0 && !selectedVoiceUri) {
        const english = available.find((v) => v.lang.startsWith('en')) || available[0];
        setSelectedVoiceUri(english.voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [supported, selectedVoiceUri]);

  const stop = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    setPaused(false);
    setActiveId(null);
  }, [supported]);

  const speak = useCallback(
    (text: string, id = 'default') => {
      if (!supported || !text.trim()) return;
      if (activeId === id && speaking) {
        stop();
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = rate;
      const chosen = voices.find((v) => v.voiceURI === selectedVoiceUri);
      if (chosen) utterance.voice = chosen;
      utterance.onend = () => {
        setSpeaking(false);
        setPaused(false);
        setActiveId(null);
      };
      utterance.onerror = () => {
        setSpeaking(false);
        setPaused(false);
        setActiveId(null);
      };
      setSpeaking(true);
      setPaused(false);
      setActiveId(id);
      window.speechSynthesis.speak(utterance);
    },
    [supported, activeId, speaking, stop, rate, voices, selectedVoiceUri],
  );

  const togglePause = useCallback(() => {
    if (!supported || !speaking) return;
    if (paused) {
      window.speechSynthesis.resume();
      setPaused(false);
    } else {
      window.speechSynthesis.pause();
      setPaused(true);
    }
  }, [supported, speaking, paused]);

  useEffect(() => {
    return () => {
      if (supported) window.speechSynthesis.cancel();
    };
  }, [supported]);

  return {
    supported,
    speaking,
    paused,
    activeId,
    rate,
    setRate,
    voices,
    selectedVoiceUri,
    setSelectedVoiceUri,
    speak,
    stop,
    togglePause,
  };
}
