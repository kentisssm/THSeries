/** Where an event can take place, in alphabetical order. */
export const COUNTRIES = `
Afghanistan|Albania|Algeria|Andorra|Angola|Antigua and Barbuda|Argentina|Armenia|Australia|Austria|Azerbaijan|
Bahamas|Bahrain|Bangladesh|Barbados|Belarus|Belgium|Belize|Benin|Bhutan|Bolivia|Bosnia and Herzegovina|Botswana|
Brazil|Brunei|Bulgaria|Burkina Faso|Burundi|Cambodia|Cameroon|Canada|Cape Verde|Central African Republic|Chad|Chile|
China|Colombia|Comoros|Congo|Costa Rica|Croatia|Cuba|Cyprus|Czechia|Democratic Republic of the Congo|Denmark|
Djibouti|Dominica|Dominican Republic|Ecuador|Egypt|El Salvador|Equatorial Guinea|Eritrea|Estonia|Eswatini|Ethiopia|
Fiji|Finland|France|Gabon|Gambia|Georgia|Germany|Ghana|Greece|Grenada|Guatemala|Guinea|Guinea-Bissau|Guyana|Haiti|
Honduras|Hong Kong|Hungary|Iceland|India|Indonesia|Iran|Iraq|Ireland|Israel|Italy|Ivory Coast|Jamaica|Japan|Jordan|
Kazakhstan|Kenya|Kiribati|Kosovo|Kuwait|Kyrgyzstan|Laos|Latvia|Lebanon|Lesotho|Liberia|Libya|Liechtenstein|
Lithuania|Luxembourg|Macau|Madagascar|Malawi|Malaysia|Maldives|Mali|Malta|Marshall Islands|Mauritania|Mauritius|
Mexico|Micronesia|Moldova|Monaco|Mongolia|Montenegro|Morocco|Mozambique|Myanmar|Namibia|Nauru|Nepal|Netherlands|
New Zealand|Nicaragua|Niger|Nigeria|North Korea|North Macedonia|Norway|Oman|Pakistan|Palau|Palestine|Panama|
Papua New Guinea|Paraguay|Peru|Philippines|Poland|Portugal|Puerto Rico|Qatar|Romania|Russia|Rwanda|
Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines|Samoa|San Marino|São Tomé and Príncipe|
Saudi Arabia|Senegal|Serbia|Seychelles|Sierra Leone|Singapore|Slovakia|Slovenia|Solomon Islands|Somalia|
South Africa|South Korea|South Sudan|Spain|Sri Lanka|Sudan|Suriname|Sweden|Switzerland|Syria|Taiwan|Tajikistan|
Tanzania|Thailand|Timor-Leste|Togo|Tonga|Trinidad and Tobago|Tunisia|Turkey|Turkmenistan|Tuvalu|Uganda|Ukraine|
United Arab Emirates|United Kingdom|United States|Uruguay|Uzbekistan|Vanuatu|Vatican City|Venezuela|Vietnam|Yemen|
Zambia|Zimbabwe`
  .split('|')
  .map((name) => name.trim())

/** The currency of each country, by its ISO code. Several share one. */
const CURRENCIES: Record<string, string> = {
  EUR: 'Andorra|Austria|Belgium|Bulgaria|Croatia|Cyprus|Estonia|Finland|France|Germany|Greece|Ireland|Italy|Kosovo|Latvia|Lithuania|Luxembourg|Malta|Monaco|Montenegro|Netherlands|Portugal|San Marino|Slovakia|Slovenia|Spain|Vatican City',
  USD: 'United States|Ecuador|El Salvador|Marshall Islands|Micronesia|Palau|Panama|Puerto Rico|Timor-Leste|Zimbabwe',
  XOF: 'Benin|Burkina Faso|Guinea-Bissau|Ivory Coast|Mali|Niger|Senegal|Togo',
  XAF: 'Cameroon|Central African Republic|Chad|Congo|Equatorial Guinea|Gabon',
  XCD: 'Antigua and Barbuda|Dominica|Grenada|Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines',
  AUD: 'Australia|Kiribati|Nauru|Tuvalu',
  CHF: 'Switzerland|Liechtenstein',
  ILS: 'Israel|Palestine',
  AFN: 'Afghanistan', ALL: 'Albania', DZD: 'Algeria', AOA: 'Angola', ARS: 'Argentina', AMD: 'Armenia',
  AZN: 'Azerbaijan', BSD: 'Bahamas', BHD: 'Bahrain', BDT: 'Bangladesh', BBD: 'Barbados', BYN: 'Belarus',
  BZD: 'Belize', BTN: 'Bhutan', BOB: 'Bolivia', BAM: 'Bosnia and Herzegovina', BWP: 'Botswana', BRL: 'Brazil',
  BND: 'Brunei', BIF: 'Burundi', KHR: 'Cambodia', CAD: 'Canada', CVE: 'Cape Verde', CLP: 'Chile', CNY: 'China',
  COP: 'Colombia', KMF: 'Comoros', CRC: 'Costa Rica', CUP: 'Cuba', CZK: 'Czechia',
  CDF: 'Democratic Republic of the Congo', DKK: 'Denmark', DJF: 'Djibouti', DOP: 'Dominican Republic',
  EGP: 'Egypt', ERN: 'Eritrea', SZL: 'Eswatini', ETB: 'Ethiopia', FJD: 'Fiji', GMD: 'Gambia', GEL: 'Georgia',
  GHS: 'Ghana', GTQ: 'Guatemala', GNF: 'Guinea', GYD: 'Guyana', HTG: 'Haiti', HNL: 'Honduras', HKD: 'Hong Kong',
  HUF: 'Hungary', ISK: 'Iceland', INR: 'India', IDR: 'Indonesia', IRR: 'Iran', IQD: 'Iraq', JMD: 'Jamaica',
  JPY: 'Japan', JOD: 'Jordan', KZT: 'Kazakhstan', KES: 'Kenya', KWD: 'Kuwait', KGS: 'Kyrgyzstan', LAK: 'Laos',
  LBP: 'Lebanon', LSL: 'Lesotho', LRD: 'Liberia', LYD: 'Libya', MOP: 'Macau', MGA: 'Madagascar', MWK: 'Malawi',
  MYR: 'Malaysia', MVR: 'Maldives', MRU: 'Mauritania', MUR: 'Mauritius', MXN: 'Mexico', MDL: 'Moldova',
  MNT: 'Mongolia', MAD: 'Morocco', MZN: 'Mozambique', MMK: 'Myanmar', NAD: 'Namibia', NPR: 'Nepal',
  NZD: 'New Zealand', NIO: 'Nicaragua', NGN: 'Nigeria', KPW: 'North Korea', MKD: 'North Macedonia', NOK: 'Norway',
  OMR: 'Oman', PKR: 'Pakistan', PGK: 'Papua New Guinea', PYG: 'Paraguay', PEN: 'Peru', PHP: 'Philippines',
  PLN: 'Poland', QAR: 'Qatar', RON: 'Romania', RUB: 'Russia', RWF: 'Rwanda', WST: 'Samoa',
  STN: 'São Tomé and Príncipe', SAR: 'Saudi Arabia', RSD: 'Serbia', SCR: 'Seychelles', SLE: 'Sierra Leone',
  SGD: 'Singapore', SBD: 'Solomon Islands', SOS: 'Somalia', ZAR: 'South Africa', KRW: 'South Korea',
  SSP: 'South Sudan', LKR: 'Sri Lanka', SDG: 'Sudan', SRD: 'Suriname', SEK: 'Sweden', SYP: 'Syria', TWD: 'Taiwan',
  TJS: 'Tajikistan', TZS: 'Tanzania', THB: 'Thailand', TOP: 'Tonga', TTD: 'Trinidad and Tobago', TND: 'Tunisia',
  TRY: 'Turkey', TMT: 'Turkmenistan', UGX: 'Uganda', UAH: 'Ukraine', AED: 'United Arab Emirates',
  GBP: 'United Kingdom', UYU: 'Uruguay', UZS: 'Uzbekistan', VUV: 'Vanuatu', VES: 'Venezuela', VND: 'Vietnam',
  YER: 'Yemen', ZMW: 'Zambia',
}
const CURRENCY_OF = new Map(
  Object.entries(CURRENCIES).flatMap(([code, names]) => names.split('|').map((name) => [name, code] as const)),
)

/** The currency code of a country, such as PHP for the Philippines, or '' if it isn't known. */
export const currencyOf = (country: string | null | undefined) => (country && CURRENCY_OF.get(country)) || ''

/**
 * A ticket price as shown. A plain number gets the currency of the country and thousands separators:
 * 20420 in the Philippines is PHP 20,420. Anything else, such as USD 150 or Free, stays as it was written.
 */
export function priceText(price: string, country: string | null | undefined) {
  const text = price.trim()
  if (!/^\d[\d,]*(\.\d{1,2})?$/.test(text)) return text
  const amount = Number(text.replace(/,/g, ''))
  if (!Number.isFinite(amount)) return text
  // Cents stay two digits: 99.5 is 99.50.
  const cents = text.includes('.') ? 2 : 0
  const number = amount.toLocaleString('en-US', { minimumFractionDigits: cents, maximumFractionDigits: cents })
  const code = currencyOf(country)
  return code ? `${code} ${number}` : number
}
