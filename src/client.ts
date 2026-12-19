import * as Djs from "discord.js";
import Enmap from "enmap";
import type { EventGuildData, WizardState } from "@/interface";
export class EClient extends Djs.Client {
	public settings: Enmap<EventGuildData>;
	/** Wizards in progress, saved to survive a restart of the bot */
	public wizards: Enmap<WizardState>;

	constructor(options: Djs.ClientOptions) {
		super(options);
		this.settings = new Enmap({
			name: "settings",
		});
		this.wizards = new Enmap({
			name: "wizards",
		});
	}
}
