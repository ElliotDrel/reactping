"use client";

import { type FormEvent, useEffect, useRef } from "react";

export function FeedbackForm() {
  // When the form appeared, including after client-side navigation; a POST without `elapsed` is treated as a bot.
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);

  function stampElapsed(event: FormEvent<HTMLFormElement>) {
    const elapsed = event.currentTarget.elements.namedItem("elapsed") as HTMLInputElement;
    elapsed.value = String(Math.round(performance.now() - shownAt.current));
  }

  return (
    <form className="form" method="post" action="/api/feedback" onSubmit={stampElapsed}>
      <label htmlFor="message">Feedback</label>
      <textarea
        id="message"
        name="message"
        rows={6}
        maxLength={5000}
        placeholder="Tell us what's on your mind..."
        required
      ></textarea>
      <p className="hint">Want to hear back when it ships? Add your name and email. Both optional.</p>
      <label htmlFor="name">
        Name <span>(optional)</span>
      </label>
      <input id="name" name="name" type="text" maxLength={100} autoComplete="name" placeholder="Your name" />
      <label htmlFor="email">
        Email <span>(optional)</span>
      </label>
      <input id="email" name="email" type="email" maxLength={254} autoComplete="email" placeholder="Your email" />
      {/* Spam honeypot: people never see or fill this field; bots that fill every field do. */}
      <div className="trap" aria-hidden="true" inert>
        <label htmlFor="contact_pref">Leave this empty</label>
        <input id="contact_pref" name="contact_pref" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <input type="hidden" name="elapsed" />
      <button className="btn btn-large" type="submit">
        Submit feedback
      </button>
    </form>
  );
}
