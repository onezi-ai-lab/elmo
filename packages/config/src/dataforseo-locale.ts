type EnvMap = Record<string, string | undefined>;

export interface DataforseoLocale {
	locationCode: number;
	/** Sent to the SERP organic and ChatGPT scraper endpoints. */
	languageCode: string;
	/** Sent to Google AI Mode and the Gemini scraper, which list some languages only with a region. */
	regionalLanguageCode: string;
}

const DEFAULT_LOCATION_CODE = 2840;
const DEFAULT_LANGUAGE_CODE = "en";

// AI Mode's language list has "pt-BR" but no "pt", and only "zh-CN"/"zh-TW" for
// Chinese; the Gemini scraper rejects a bare "pt" the same way.
const REGIONAL_LANGUAGE_CODES: Record<string, string> = {
	pt: "pt-BR",
	zh: "zh-CN",
};

const LANGUAGE_CODE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,4})?$/;

export function regionalLanguageCode(languageCode: string): string {
	if (languageCode.includes("-")) return languageCode;
	return REGIONAL_LANGUAGE_CODES[languageCode] ?? languageCode;
}

/** Throws on a malformed value, so a typo fails startup instead of every run. */
export function dataforseoLocaleFromEnv(env: EnvMap = process.env): DataforseoLocale {
	const rawLocation = env.DATAFORSEO_LOCATION_CODE?.trim();
	const rawLanguage = env.DATAFORSEO_LANGUAGE_CODE?.trim();

	let locationCode = DEFAULT_LOCATION_CODE;
	if (rawLocation) {
		if (!/^\d+$/.test(rawLocation) || Number(rawLocation) <= 0) {
			throw new Error(
				`Invalid DATAFORSEO_LOCATION_CODE: "${rawLocation}". Use a numeric DataForSEO location code, such as 2840.`,
			);
		}
		locationCode = Number(rawLocation);
	}

	const languageCode = rawLanguage || DEFAULT_LANGUAGE_CODE;
	if (!LANGUAGE_CODE_PATTERN.test(languageCode)) {
		throw new Error(
			`Invalid DATAFORSEO_LANGUAGE_CODE: "${languageCode}". Use a DataForSEO language code, such as en or pt.`,
		);
	}

	return { locationCode, languageCode, regionalLanguageCode: regionalLanguageCode(languageCode) };
}
