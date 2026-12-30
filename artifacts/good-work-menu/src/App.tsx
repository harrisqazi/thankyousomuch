import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { Route, Switch } from 'wouter';
import { useSendInquiry } from '@workspace/api-client-react';
import { CUSTOM_PRODUCT, PRODUCTS, type ProductId } from '@workspace/api-zod';
import { Studio } from './components/Studio';
import { PrivacyPage, SmsTermsPage } from './components/LegalPage';
import { CheckoutCancelPage, CheckoutSuccessPage } from './components/CheckoutPages';
import { formatCents, startCheckout, useCheckoutConfig } from './lib/checkout';

const queryClient = new QueryClient();

type InquiryFields = {
  name: string;
  businessName: string;
  email: string;
  phone: string;
  message: string;
  website: string;
};

const emptyFields: InquiryFields = {
  name: '',
  businessName: '',
  email: '',
  phone: '',
  message: '',
  website: '',
};

type DialogMode = 'inquiry' | 'ready';

const isStandardProduct = (id: string) => PRODUCTS.some((product) => product.id === id);

function InquiryDialog({
  open,
  onOpenChange,
  serviceId,
  project,
  initialMode = 'inquiry',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serviceId: ProductId;
  project?: string;
  initialMode?: DialogMode;
}) {
  const service = serviceId === CUSTOM_PRODUCT.id
    ? CUSTOM_PRODUCT
    : PRODUCTS.find((item) => item.id === serviceId);
  const [when,setWhen]=useState('');
  const prefix = project ? `15-minute meeting request — ${project}\nPreferred time: ${when || 'Flexible'}\n` : '';
  const [fields, setFields] = useState<InquiryFields>(emptyFields);
  const [accepted, setAccepted] = useState(false);
  const [emailDelayed, setEmailDelayed] = useState(false);
  const [formError, setFormError] = useState('');
  const [mode, setMode] = useState<DialogMode>(initialMode);
  const [checkoutServiceId, setCheckoutServiceId] = useState('');
  const [checkoutPending, setCheckoutPending] = useState(false);
  const [checkoutFallback, setCheckoutFallback] = useState(false);
  const [readySubmitQueued, setReadySubmitQueued] = useState(false);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const sendInquiry = useSendInquiry();
  const ready = mode === 'ready';
  const checkoutConfig = useCheckoutConfig(open);
  const checkoutPrice = checkoutConfig?.prices.find((price) => price.serviceId === checkoutServiceId);
  const checkoutAvailable = checkoutConfig?.enabled !== false;
  const pending = sendInquiry.isPending || checkoutPending;

  useEffect(() => {
    if (open) {
      setFields(emptyFields);
      setWhen('');
      setAccepted(false);
      setEmailDelayed(false);
      setFormError('');
      setMode(initialMode);
      setCheckoutServiceId(isStandardProduct(serviceId) ? serviceId : '');
      setCheckoutPending(false);
      setCheckoutFallback(false);
      sendInquiry.reset();
    }
  // Reset only when a new panel is opened, not when the mutation object changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, serviceId, initialMode]);

  useEffect(() => {
    if (!readySubmitQueued) return;
    setReadySubmitQueued(false);
    formRef.current?.requestSubmit();
  }, [readySubmitQueued]);

  const moveForward = () => {
    setMode('ready');
    setFormError('');
    setReadySubmitQueued(true);
  };

  const changeField = (field: keyof InquiryFields, value: string) => {
    setFields((current) => ({ ...current, [field]: value }));
    if (formError) setFormError('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError('');
    if (ready) {
      setCheckoutPending(true);
      try {
        const result = await startCheckout({
          serviceId: checkoutServiceId,
          name: fields.name.trim(),
          businessName: fields.businessName.trim(),
          email: fields.email.trim(),
          phone: fields.phone.trim(),
          message: fields.message.trim(),
          website: fields.website.trim(),
        });
        if (result.checkoutUrl) {
          window.location.assign(result.checkoutUrl);
          return;
        }
        setCheckoutFallback(true);
        setAccepted(true);
      } catch (error) {
        setFormError(error instanceof Error && error.message ? error.message : 'Something interrupted the request. Please try again.');
      }
      setCheckoutPending(false);
      return;
    }
    try {
      const result = await sendInquiry.mutateAsync({
        data: {
          serviceId,
          name: fields.name.trim(),
          businessName: fields.businessName.trim(),
          email: fields.email.trim(),
          phone: fields.phone.trim(),
          message: prefix + fields.message.trim(),
          website: fields.website.trim(),
        },
      });
      if (result.accepted) {
        setEmailDelayed(result.emailStatus === 'failed');
        setAccepted(true);
      } else {
        setFormError('We couldn’t confirm your message was delivered. Please try again.');
      }
    } catch (error) {
      const message = error instanceof Error && error.message
        ? error.message
        : 'Something interrupted the send. Please try again.';
      setFormError(message);
    }
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content
          className="dialog-panel"
          aria-describedby="inquiry-description"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            firstFieldRef.current?.focus();
          }}
        >
          <div className="mb-6 flex items-start justify-between gap-4 border-b border-[#161616]/20 pb-5">
            <div>
              <p className="mono mb-2 text-[.68rem] uppercase tracking-[.18em] text-[#cd1725]">Thank you for reaching out</p>
              <DialogPrimitive.Title className="display text-3xl leading-[1.05] sm:text-4xl">
                {accepted ? 'Request received.' : ready ? 'Let’s make it official.' : project ? 'Meet with us.' : 'Let’s talk it through.'}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description id="inquiry-description" className="mt-2 max-w-[38ch] text-sm leading-relaxed text-[#161616]/70">
                {accepted
                  ? checkoutFallback
                    ? "Your details are saved. Online checkout isn't available right now, so our team will send you a secure payment link shortly."
                    : emailDelayed
                    ? "Your message is safely saved. The email notification was delayed, so there's no need to submit it again."
                    : "Your message is safely saved and our team has been notified. We'll be in touch."
                  : ready
                    ? 'Every field is required. Next, you’ll pay securely with Stripe.'
                    : project ? 'Request a 15-minute call. We’ll email you to confirm a time.' : 'Tell us a little about your business. A real person will follow up.'}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              aria-label="Close inquiry"
              data-testid="button-close-inquiry"
              className="flex h-11 w-11 shrink-0 items-center justify-center border border-[#161616]/20 hover:bg-[#ffda43] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2457ed]"
            >
              <X size={20} strokeWidth={2.2} />
            </DialogPrimitive.Close>
          </div>
          {accepted ? (
            <div className="py-7 text-center" role="status" data-testid="status-inquiry-success">
              <span className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[#ffda43] text-[#cd1725]"><Check size={30} /></span>
              <button onClick={() => onOpenChange(false)} className="primary-button mt-7 min-h-12 bg-[#cd1725] px-7 font-extrabold text-white" data-testid="button-done-inquiry">Back to the menu</button>
            </div>
          ) : (
            <>
              {ready ? (
                <div className="mb-5 border-l-[3px] border-[#176b45] bg-white px-4 py-3" data-testid="panel-checkout-plan">
                  <label htmlFor="checkout-service" className="mono text-[.62rem] uppercase tracking-[.15em] text-[#161616]/65">I’m ready to start <span className="text-[#cd1725]">*</span></label>
                  <select id="checkout-service" form="inquiry-form" className="field mt-1 font-extrabold" required value={checkoutServiceId} onChange={(e) => setCheckoutServiceId(e.target.value)} data-testid="select-checkout-service">
                    <option value="" disabled>Choose a service</option>
                    {PRODUCTS.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                  </select>
                  {checkoutPrice && (
                    <p className="mt-2 text-sm font-semibold" data-testid="text-checkout-price">
                      {formatCents(checkoutPrice.monthlyCents)}/month{checkoutPrice.setupCents > 0 ? ` + ${formatCents(checkoutPrice.setupCents)} one-time setup on your first invoice` : ''}. Month-to-month.
                    </p>
                  )}
                </div>
              ) : (
              <div className="mb-5 flex items-start justify-between gap-3 border-l-[3px] border-[#cd1725] bg-white px-4 py-3">
                <div>
                  <p className="mono text-[.62rem] uppercase tracking-[.15em] text-[#161616]/65">I’m interested in</p>
                  <p className="mt-1 font-extrabold leading-tight" data-testid="text-selected-service">{project ?? service?.name ?? 'A custom setup'}</p>
                </div>
                <span className="mono mt-1 text-[.62rem] uppercase tracking-[.12em] text-[#161616]/65">Selected</span>
              </div>
              )}
              <form id="inquiry-form" ref={formRef} onSubmit={handleSubmit}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    <span className="form-label">Your name <span className="text-[#cd1725]">*</span></span>
                    <input ref={firstFieldRef} className="field" autoComplete="name" required maxLength={100} value={fields.name} onChange={(e) => changeField('name', e.target.value)} placeholder="Name" data-testid="input-inquiry-name" />
                  </label>
                  <label>
                    <span className="form-label">Business name <span className="text-[#cd1725]">*</span></span>
                    <input className="field" autoComplete="organization" required maxLength={120} value={fields.businessName} onChange={(e) => changeField('businessName', e.target.value)} placeholder="Your business" data-testid="input-inquiry-business" />
                  </label>
                  <label>
                    <span className="form-label">Email <span className="text-[#cd1725]">*</span></span>
                    <input className="field" type="email" autoComplete="email" required maxLength={254} value={fields.email} onChange={(e) => changeField('email', e.target.value)} placeholder="you@yourbusiness.com" data-testid="input-inquiry-email" />
                  </label>
                  <label>
                    <span className="form-label">Phone {ready ? <span className="text-[#cd1725]">*</span> : <span className="font-normal text-[#161616]/65">(optional)</span>}</span>
                    <input className="field" type="tel" autoComplete="tel" required={ready} minLength={ready ? 10 : undefined} maxLength={50} value={fields.phone} onChange={(e) => changeField('phone', e.target.value)} placeholder="(555) 000-0000" data-testid="input-inquiry-phone" />
                  </label>
                </div>
                {project && <label className="mt-4 block"><span className="form-label">Preferred time and time zone (optional)</span>
                  <input className="field" maxLength={120} value={when} onChange={e=>setWhen(e.target.value)} placeholder="Thursday afternoon, Eastern time" /></label>}
                <label className="mt-4 block">
                  <span className="form-label">What would you like help with? {ready ? <span className="text-[#cd1725]">*</span> : <span className="font-normal text-[#161616]/65">(optional)</span>}</span>
                  <textarea className="field min-h-24 resize-y" required={ready} maxLength={project?3700:4000} value={fields.message} onChange={(e) => changeField('message', e.target.value)} placeholder="Please leave out confidential information." data-testid="input-inquiry-message" />
                </label>
                <div aria-hidden="true" className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden">
                  <label htmlFor="inquiry-website">Website</label>
                  <input id="inquiry-website" tabIndex={-1} autoComplete="off" value={fields.website} onChange={(e) => changeField('website', e.target.value)} />
                </div>
                {formError && (
                  <div role="alert" className="mt-4 border border-[#cd1725]/35 bg-[#cd1725]/[.06] px-4 py-3 text-sm leading-relaxed text-[#cd1725]" data-testid="status-inquiry-error">
                    <p>{formError}</p>
                    <p className="mt-1 font-bold">Your details are still here. Please try again.</p>
                  </div>
                )}
                {ready && !checkoutAvailable && (
                  <p className="mt-4 border border-[#161616]/20 bg-[#ffda43]/40 px-4 py-3 text-sm leading-relaxed" data-testid="status-checkout-unavailable">
                    Online checkout is temporarily unavailable. Submit and we’ll save your details and send you a secure payment link.
                  </p>
                )}
                <button
                  type="submit"
                  disabled={pending}
                  className={`primary-button mt-5 flex min-h-[54px] w-full items-center justify-center gap-3 px-5 font-extrabold text-white disabled:cursor-wait disabled:opacity-65 ${ready ? 'bg-[#176b45]' : 'bg-[#cd1725]'}`}
                  data-testid={ready ? 'button-submit-checkout' : 'button-submit-inquiry'}
                >
                  {pending ? (
                    <><span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" /> {ready ? 'Saving your details…' : 'Sending your note…'}</>
                  ) : ready
                    ? checkoutAvailable ? <>CONTINUE TO SECURE CHECKOUT ↗</> : <>SAVE &amp; REQUEST PAYMENT LINK ↗</>
                    : project ? 'REQUEST A MEETING ↗' : <>LET&apos;S GET STARTED ↗</>}
                </button>
                {ready ? (
                  <p className="mt-3 text-center text-xs leading-relaxed text-[#161616]/65">
                    Just want to talk first?{' '}
                    <button type="button" onClick={() => { setMode('inquiry'); setFormError(''); }} className="font-bold text-[#161616] underline underline-offset-2" data-testid="button-back-to-inquiry">Send a message instead</button>
                  </p>
                ) : serviceId === CUSTOM_PRODUCT.id ? null : (
                  <>
                    <button
                      type="button"
                      onClick={moveForward}
                      disabled={pending}
                      className="secondary-button mt-3 flex min-h-[50px] w-full items-center justify-center gap-2 border-2 border-[#176b45] bg-white px-5 text-sm font-extrabold uppercase tracking-[.04em] text-[#176b45] disabled:opacity-65"
                      data-testid="button-ready-to-move-forward"
                    >
                      I&apos;m ready to move forward →
                    </button>
                    <p className="mt-3 text-center text-xs leading-relaxed text-[#161616]/65">No pressure. Just a real conversation about your follow-up.</p>
                  </>
                )}
              </form>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Home({ startReady = false }: { startReady?: boolean }) {
  const [inquiryOpen, setInquiryOpen] = useState(startReady);

  const [selectedService, setSelectedService] = useState<ProductId>(startReady ? CUSTOM_PRODUCT.id : PRODUCTS[0].id);
  const [dialogMode, setDialogMode] = useState<DialogMode>(startReady ? 'ready' : 'inquiry');
  const openerRef = useRef<HTMLElement | null>(null);


  const [project, setProject] = useState<string>();
  const openInquiry = (serviceId: ProductId, topic?: string) => {
    setProject(topic);
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedService(serviceId);
    setDialogMode('inquiry');
    setInquiryOpen(true);
  };

  const changeInquiryOpen = (nextOpen: boolean) => {
    setInquiryOpen(nextOpen);
    if (!nextOpen && window.location.pathname === '/start') {
      window.history.replaceState(null, '', '/');
    }
    if (!nextOpen) {
      window.requestAnimationFrame(() => openerRef.current?.focus());
    }
  };

  return (
    <>
      <Studio blocked={startReady} meet={topic=>openInquiry(CUSTOM_PRODUCT.id,topic)} plan={id=>{openInquiry(id);setDialogMode('ready')}} />
      <InquiryDialog project={project} open={inquiryOpen} onOpenChange={changeInquiryOpen} serviceId={selectedService} initialMode={dialogMode} />
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Switch>
        <Route path="/privacy" component={PrivacyPage} />
        <Route path="/sms-terms" component={SmsTermsPage} />
        <Route path="/checkout/success" component={CheckoutSuccessPage} />
        <Route path="/checkout/cancel" component={CheckoutCancelPage} />
        <Route path="/start">{() => <Home startReady />}</Route>
        <Route>{() => <Home />}</Route>
      </Switch>
    </QueryClientProvider>
  );
}

export default App;
