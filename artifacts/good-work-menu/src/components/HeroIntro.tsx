export function HeroIntro() {
  return (
    <div className="mt-4 max-w-[760px] text-[.98rem] leading-relaxed sm:mt-5 sm:text-lg">
      <p className="reveal reveal-delay-1 font-semibold" data-testid="text-hero-intro">
        Copied a customer’s address from an email into a work order?
      </p>
      <p className="reveal reveal-delay-2 mt-2 font-semibold sm:mt-3">
        Then typed it again to send the invoice?
      </p>
      <p className="reveal reveal-delay-3 mt-2 font-semibold sm:mt-3" data-testid="text-hero-thank-you">
        Show us the steps. We’ll connect the tools so you enter it once.
      </p>
    </div>
  );
}
