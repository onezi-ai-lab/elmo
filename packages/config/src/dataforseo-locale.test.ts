import { describe, expect, it } from "vitest";
import { dataforseoLocaleFromEnv, regionalLanguageCode } from "./dataforseo-locale";

describe("dataforseoLocaleFromEnv", () => {
	it("defaults to the United States in English", () => {
		expect(dataforseoLocaleFromEnv({})).toEqual({
			locationCode: 2840,
			languageCode: "en",
			regionalLanguageCode: "en",
		});
	});

	it("treats blank values as unset", () => {
		expect(dataforseoLocaleFromEnv({ DATAFORSEO_LOCATION_CODE: " ", DATAFORSEO_LANGUAGE_CODE: "" })).toMatchObject({
			locationCode: 2840,
			languageCode: "en",
		});
	});

	it("reads Brazil in Portuguese and gives the regional endpoints pt-BR", () => {
		expect(dataforseoLocaleFromEnv({ DATAFORSEO_LOCATION_CODE: "2076", DATAFORSEO_LANGUAGE_CODE: "pt" })).toEqual({
			locationCode: 2076,
			languageCode: "pt",
			regionalLanguageCode: "pt-BR",
		});
	});

	it("rejects a location code that is not a positive integer", () => {
		for (const value of ["brazil", "20.76", "-2076", "0"]) {
			expect(() => dataforseoLocaleFromEnv({ DATAFORSEO_LOCATION_CODE: value })).toThrow(/DATAFORSEO_LOCATION_CODE/);
		}
	});

	it("rejects a language that is not a language code", () => {
		for (const value of ["Portuguese", "pt_BR", "PT"]) {
			expect(() => dataforseoLocaleFromEnv({ DATAFORSEO_LANGUAGE_CODE: value })).toThrow(/DATAFORSEO_LANGUAGE_CODE/);
		}
	});
});

describe("regionalLanguageCode", () => {
	it("adds the region DataForSEO requires for Portuguese and Chinese", () => {
		expect(regionalLanguageCode("pt")).toBe("pt-BR");
		expect(regionalLanguageCode("zh")).toBe("zh-CN");
	});

	it("keeps a code that already names a region", () => {
		expect(regionalLanguageCode("zh-TW")).toBe("zh-TW");
		expect(regionalLanguageCode("pt-BR")).toBe("pt-BR");
	});

	it("keeps languages that are listed without a region", () => {
		expect(regionalLanguageCode("en")).toBe("en");
		expect(regionalLanguageCode("es")).toBe("es");
	});
});
