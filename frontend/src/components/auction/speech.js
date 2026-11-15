export function isSpeechSupported() {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

export function speak(message, { repetitions = 1, rate = 1 } = {}) {
  if (!isSpeechSupported()) return;

  for (let repetition = 0; repetition < repetitions; repetition += 1) {
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = "en-IN";
    utterance.rate = rate;
    window.speechSynthesis.speak(utterance);
  }
}

export function stopSpeech() {
  if (isSpeechSupported()) window.speechSynthesis.cancel();
}
