// Self-update: ask GitHub if there's a newer release and, with the user's OK, download +
// install it and relaunch. All imports are dynamic so the browser preview (which has no Tauri
// runtime) never pulls them in.

/** The app stays open for days: looking only when it starts would miss most releases. */
const EVERY = 6 * 60 * 60 * 1000;

/** versions already offered: "Later" is for as long as the app is open */
const offered = new Set<string>();

/** Look now and then every few hours; each new version is offered once. */
export function watchForUpdates(lang: () => "it" | "en"): void {
	void checkForUpdate(lang());
	window.setInterval(() => void checkForUpdate(lang()), EVERY);
}

/** Look once; prompt, install and relaunch if the user agrees. */
export async function checkForUpdate(lang: "it" | "en"): Promise<void> {
	try {
		const { check } = await import("@tauri-apps/plugin-updater");
		const update = await check();
		if (!update || offered.has(update.version)) return;
		offered.add(update.version);

		const T = (it: string, en: string) => (lang === "it" ? it : en);
		const { ask, message } = await import("@tauri-apps/plugin-dialog");
		const title = T("Aggiorna xyz.log", "Update xyz.log");
		const go = await ask(
			T(
				`È uscita xyz.log ${update.version} (hai la ${update.currentVersion}).\n\nLa scarico e la installo ora? L'app si riavvia da sola.`,
				`xyz.log ${update.version} is available (you have ${update.currentVersion}).\n\nDownload and install it now? The app will restart.`
			),
			{ title, kind: "info", okLabel: T("Aggiorna", "Update"), cancelLabel: T("Più tardi", "Later") }
		);
		if (!go) return;

		try {
			await update.downloadAndInstall();
		} catch (err) {
			// the user said yes: they have to know that nothing happened
			console.error("update failed", err);
			offered.delete(update.version);
			await message(
				T("L'aggiornamento non è riuscito. Riprovo più tardi.", "The update didn't work. I'll try again later."),
				{ title, kind: "error" }
			);
			return;
		}
		const { relaunch } = await import("@tauri-apps/plugin-process");
		await relaunch();
	} catch (err) {
		// offline, or a release without the PC app: look again next time
		console.error("update check failed", err);
	}
}
