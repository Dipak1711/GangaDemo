/**
 * Country → State → District → Taluka reference data for address forms.
 *
 * Every supported country lists all of its states. District and taluka lists
 * are filled in where they are known; anywhere a list is missing the address
 * form falls back to free text, so no address is ever blocked by missing data.
 * To extend coverage, add entries to DISTRICTS / TALUKAS below.
 */

export const DEFAULT_COUNTRY = 'India'

const STATES: Record<string, string[]> = {
  India: [
    'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
    'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan',
    'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
    // Union territories
    'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh',
    'Lakshadweep', 'Puducherry',
  ],
  'United States': [
    'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'District of Columbia', 'Florida', 'Georgia',
    'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan',
    'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York',
    'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota',
    'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming',
  ],
  'United Arab Emirates': ['Abu Dhabi', 'Ajman', 'Dubai', 'Fujairah', 'Ras Al Khaimah', 'Sharjah', 'Umm Al Quwain'],
  'United Kingdom': ['England', 'Northern Ireland', 'Scotland', 'Wales'],
  Nepal: ['Koshi', 'Madhesh', 'Bagmati', 'Gandaki', 'Lumbini', 'Karnali', 'Sudurpashchim'],
  Bangladesh: ['Barishal', 'Chattogram', 'Dhaka', 'Khulna', 'Mymensingh', 'Rajshahi', 'Rangpur', 'Sylhet'],
}

/** Keyed by `${country}/${state}`. */
const DISTRICTS: Record<string, string[]> = {
  'India/Gujarat': [
    'Ahmedabad', 'Amreli', 'Anand', 'Aravalli', 'Banaskantha', 'Bharuch', 'Bhavnagar', 'Botad', 'Chhota Udaipur', 'Dahod', 'Dang',
    'Devbhumi Dwarka', 'Gandhinagar', 'Gir Somnath', 'Jamnagar', 'Junagadh', 'Kheda', 'Kutch', 'Mahisagar', 'Mehsana', 'Morbi', 'Narmada',
    'Navsari', 'Panchmahal', 'Patan', 'Porbandar', 'Rajkot', 'Sabarkantha', 'Surat', 'Surendranagar', 'Tapi', 'Vadodara', 'Valsad', 'Vav-Tharad',
  ],
  'India/Maharashtra': [
    'Ahilyanagar', 'Akola', 'Amravati', 'Beed', 'Bhandara', 'Buldhana', 'Chandrapur', 'Chhatrapati Sambhajinagar', 'Dharashiv', 'Dhule',
    'Gadchiroli', 'Gondia', 'Hingoli', 'Jalgaon', 'Jalna', 'Kolhapur', 'Latur', 'Mumbai City', 'Mumbai Suburban', 'Nagpur', 'Nanded',
    'Nandurbar', 'Nashik', 'Palghar', 'Parbhani', 'Pune', 'Raigad', 'Ratnagiri', 'Sangli', 'Satara', 'Sindhudurg', 'Solapur', 'Thane',
    'Wardha', 'Washim', 'Yavatmal',
  ],
}

/** Keyed by `${country}/${state}/${district}`. Offered as suggestions; any other taluka can be typed. */
const TALUKAS: Record<string, string[]> = {
  'India/Gujarat/Rajkot': ['Rajkot', 'Dhoraji', 'Gondal', 'Jamkandorna', 'Jasdan', 'Jetpur', 'Kotda Sangani', 'Lodhika', 'Paddhari', 'Upleta', 'Vinchhiya'],
  'India/Gujarat/Morbi': ['Morbi', 'Halvad', 'Maliya', 'Tankara', 'Wankaner'],
  'India/Gujarat/Jamnagar': ['Jamnagar', 'Dhrol', 'Jamjodhpur', 'Jodiya', 'Kalavad', 'Lalpur'],
  'India/Gujarat/Ahmedabad': ['Ahmedabad City', 'Bavla', 'Daskroi', 'Detroj-Rampura', 'Dhandhuka', 'Dholera', 'Dholka', 'Mandal', 'Sanand', 'Viramgam'],
  'India/Gujarat/Surat': ['Surat City', 'Bardoli', 'Choryasi', 'Kamrej', 'Mahuva', 'Mandvi', 'Mangrol', 'Olpad', 'Palsana', 'Umarpada'],
}

export const COUNTRIES: string[] = Object.keys(STATES)

export const statesOf = (country: string): string[] => STATES[country] ?? []
export const districtsOf = (country: string, state: string): string[] => DISTRICTS[`${country}/${state}`] ?? []
export const talukasOf = (country: string, state: string, district: string): string[] => TALUKAS[`${country}/${state}/${district}`] ?? []

/** What the postal code is called in a country. */
export function postalLabel(country: string): string {
  if (country === 'India') return 'Pincode'
  if (country === 'United States') return 'ZIP code'
  return 'Postal code'
}

/** A message when the postal code is not valid for the country, otherwise null. Empty is allowed here. */
export function postalError(country: string, code: string): string | null {
  const v = code.trim()
  if (!v) return null
  if (country === 'India') return /^[1-9]\d{5}$/.test(v) ? null : 'Pincode is 6 digits and does not start with 0.'
  if (country === 'United States') return /^\d{5}(-\d{4})?$/.test(v) ? null : 'ZIP code looks like 12345 or 12345-6789.'
  return /^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$/.test(v) ? null : 'Enter a valid postal code.'
}
