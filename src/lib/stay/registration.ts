/**
 * Online check-in (guest registration) rules shared by the guest app, the server and the desk:
 * which fields a card needs, how ID numbers are masked, and the labels staff see.
 *
 * Indian guests give a document photo (front and back; a passport's back is optional).
 * Foreign nationals must use a passport and add the visa page, plus the details the desk needs
 * for Form C (filing stays manual). Each adult registers once; children are optional, except
 * that a foreign child who is registered needs the Form C details too.
 */

export const DOC_TYPES = ['aadhaar', 'passport', 'driving_licence', 'voter_id'] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const VISA_TYPES = ['tourist', 'e_tourist', 'business', 'e_business', 'employment', 'student', 'medical', 'other'] as const;
export type VisaType = (typeof VISA_TYPES)[number];
export type RegistrationStatus = 'draft' | 'submitted' | 'verified';
export type DocSide = 'front' | 'back' | 'visa';

export interface RegistrationData {
  foreign: boolean;
  /** Country of nationality for foreign nationals ("India" otherwise). */
  country: string;
  docType: DocType | '';
  /** Passport number (foreign nationals). Stored in full; always masked in responses. */
  docNumber: string;
  fullName: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  visaNumber: string;
  visaType: VisaType | '';
  visaExpiry: string;
  arrivalDate: string;
  arrivedFrom: string;
  nextDestination: string;
  consentAt?: string;
}

export const EMPTY_REGISTRATION: RegistrationData = {
  foreign: false,
  country: 'India',
  docType: '',
  docNumber: '',
  fullName: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  visaNumber: '',
  visaType: '',
  visaExpiry: '',
  arrivalDate: '',
  arrivedFrom: '',
  nextDestination: '',
};

/** Fields holding ID numbers: masked everywhere except the authorised staff document view. */
export const SECRET_FIELDS = ['docNumber', 'visaNumber'] as const;

export function maskNumber(v: string): string {
  const s = (v || '').trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, s.length - 4))}${s.slice(-4)}`;
}

export const isMasked = (v: unknown) => typeof v === 'string' && v.includes('•');

export function maskRegistration(d: RegistrationData): RegistrationData {
  return { ...d, docNumber: maskNumber(d.docNumber), visaNumber: maskNumber(d.visaNumber) };
}

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const phoneDigits = (v: string) => (v || '').replace(/[^0-9]/g, '');

export type MissingField =
  | 'country'
  | 'docType'
  | 'front'
  | 'back'
  | 'visa'
  | 'fullName'
  | 'phone'
  | 'address'
  | 'city'
  | 'docNumber'
  | 'visaNumber'
  | 'visaType'
  | 'visaExpiry'
  | 'arrivalDate'
  | 'arrivedFrom'
  | 'nextDestination';

/** What a card still needs before it can be submitted (consent is asked separately). */
export function missingFields(d: RegistrationData, files: { front: boolean; back: boolean; visa: boolean }, isChild: boolean): MissingField[] {
  const out: MissingField[] = [];
  if (!d.fullName.trim()) out.push('fullName');
  if (d.foreign) {
    if (!d.country.trim() || /^india$/i.test(d.country.trim())) out.push('country');
    if (!files.front) out.push('front');
    if (!files.visa) out.push('visa');
    if (!d.docNumber.trim()) out.push('docNumber');
    if (!d.visaNumber.trim()) out.push('visaNumber');
    if (!d.visaType) out.push('visaType');
    if (!isDate(d.visaExpiry)) out.push('visaExpiry');
    if (!isDate(d.arrivalDate)) out.push('arrivalDate');
    if (!d.arrivedFrom.trim()) out.push('arrivedFrom');
    if (!d.nextDestination.trim()) out.push('nextDestination');
  } else if (!isChild) {
    if (!d.docType) out.push('docType');
    if (!files.front) out.push('front');
    if (d.docType && d.docType !== 'passport' && !files.back) out.push('back');
  }
  if (!isChild) {
    if (phoneDigits(d.phone).length < 10) out.push('phone');
    if (!d.address.trim()) out.push('address');
    if (!d.city.trim()) out.push('city');
  }
  return out;
}

/** The step of the guest's form each missing field is on. */
export const FIELD_STEP: Record<MissingField, 1 | 2> = {
  country: 1,
  docType: 1,
  front: 1,
  back: 1,
  visa: 1,
  fullName: 2,
  phone: 2,
  address: 2,
  city: 2,
  docNumber: 2,
  visaNumber: 2,
  visaType: 2,
  visaExpiry: 2,
  arrivalDate: 2,
  arrivedFrom: 2,
  nextDestination: 2,
};

/** The desk's ID type names (front-desk booking forms). */
export const DOC_TYPE_DESK_LABEL: Record<DocType, string> = {
  aadhaar: 'Aadhaar Card',
  passport: 'Passport',
  driving_licence: 'Driving Licence',
  voter_id: 'Voter ID',
};

export const VISA_TYPE_LABEL: Record<VisaType, string> = {
  tourist: 'Tourist',
  e_tourist: 'e-Tourist',
  business: 'Business',
  e_business: 'e-Business',
  employment: 'Employment',
  student: 'Student',
  medical: 'Medical',
  other: 'Other',
};

/** Slot labels: adults first (1 = lead guest), then children. */
export function slotPlan(adults: number, children: number): { slot: number; isChild: boolean; index: number }[] {
  const a = Math.max(1, Math.min(20, adults || 1));
  const c = Math.max(0, Math.min(10, children || 0));
  return [
    ...Array.from({ length: a }, (_, i) => ({ slot: i + 1, isChild: false, index: i + 1 })),
    ...Array.from({ length: c }, (_, i) => ({ slot: a + i + 1, isChild: true, index: i + 1 })),
  ];
}
