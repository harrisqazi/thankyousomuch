export const PRIVACY_URL = 'https://www.thankyousomuch.ai/privacy';
export const SMS_TERMS_URL = 'https://www.thankyousomuch.ai/sms-terms';
export const CONTACT_NUMBER_DISPLAY = '(859) 715-8052';
export const CONTACT_NUMBER_E164 = '+18597158052';
/** iOS uses &body; Android uses ?body. `?&body=` is accepted by both. */
export const CONTACT_SMS_HREF = `sms:${CONTACT_NUMBER_E164}?&body=${encodeURIComponent('Hi! Can you help me integrate AI into my business?')}`;
export const HEADER_SMS_LABEL = 'How can we help?';
export const CONTACT_SMS_LABEL = 'Text HI to (859) 715-8052';

export const LEAD_MAGNET_LINE =
  'Text HI or call (859) 715-8052 and press 1.';
export const LEAD_MAGNET_DISCLOSURE =
  'Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase.';

/** One-block SMS CTA for homepage and campaign Message Flow / CTA fields. */
export const SMS_CTA =
  'To opt in to Thank You So Much (TYSM) inquiry texts on mobile, call (859) 715-8052, hear the text-message disclosure, and press 1, or text HI, HELLO, or HEY to +18597158052 to request a callback. We will ask your name and number, then offer times to book a call. Reply HELP for help (email admin@thankyousomuch.ai). Reply STOP to opt out. Message frequency varies. Message and data rates may apply. Consent is not a condition of purchase. Privacy policy: https://www.thankyousomuch.ai/privacy';

export const PRIVACY_PARAGRAPHS = [
  'Thank You So Much (TYSM) is operated by Frame of Reference. This privacy policy applies to thankyousomuch.ai, calls and texts to (859) 715-8052 / +18597158052, and related inquiry email.',
  'We collect the contact details and inquiry you provide, including your calling or texting number, messages, consent choices, and any name, business, or preferred callback number you share. We privately store inquiries and email them to our team to respond and retain a backup if email is unavailable.',
  'We use service providers to operate the website, store inquiries, and deliver calls, texts, and email. We do not sell your information or share mobile numbers, SMS opt-in information, or consent with third parties or affiliates for marketing or promotional purposes. Providers may process this information only as needed to operate these services.',
  'To ask about your information or request correction or deletion, email admin@thankyousomuch.ai. We may retain records needed to honor opt-outs or meet legal obligations.',
];

export const SMS_TERMS_PARAGRAPHS = [
  'TYSM inquiry texts help people request a callback, provide their name and number, and book a call time. Opt in on mobile by calling (859) 715-8052, hearing the text-message disclosure, and pressing 1, or by texting HI, HELLO, or HEY to +18597158052. Providing a number in our website contact form alone does not opt you into SMS.',
  'Message frequency varies. Message and data rates may apply. Consent is not a condition of purchase. Reply STOP to stop texts or HELP for help; email admin@thankyousomuch.ai for support. Reply START to opt back in after opting out.',
  'A callback request is not a confirmed appointment or a guarantee of an immediate response. Text delivery depends on carrier availability; carriers are not liable for delayed or undelivered messages. This service is not for emergencies. See https://www.thankyousomuch.ai/privacy for how inquiry and consent information is handled.',
];
