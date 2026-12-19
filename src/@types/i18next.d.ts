// Not from the localization module: it uses i18next itself, which makes the types circular
import type en from "../localization/locales/en.json";

declare module "i18next" {
	interface CustomTypeOptions {
		readonly resources: { translation: typeof en };
		readonly returnNull: false;
	}
}
