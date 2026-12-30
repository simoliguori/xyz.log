import { strict as assert } from "node:assert";
import { test } from "node:test";
import { parseTickTick, tasksToMarkdown } from "../src/ticktick";

const HEAD = '"Folder Name","List Name","Title","Kind","Tags","Content","Is Check list","Start Date","Due Date","Reminder","Repeat","Priority","Status","Created Time","Completed Time","Order","Timezone","Is All Day","Is Floating","Column Name","Column Order","View Mode","taskId","parentId","projectKind"';
type Row = Partial<Record<string, string>>;
const csv = (...rows: Row[]) => {
	const names = HEAD.split(",").map((n) => n.slice(1, -1));
	return ['"Date: 2026-12-30+0000"', '"Version: 7.2"', '"Status: \n0 Normal\n-1 Abandoned \n2 Completed"', HEAD,
		...rows.map((r) => names.map((n) => `"${(r[n] ?? { "List Name": "Inbox", Status: "0", Priority: "0", Kind: "TEXT" }[n] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
};
const md = (...rows: Row[]) => tasksToMarkdown(parseTickTick(csv(...rows))).markdown.split("\n").filter(Boolean);

test("a whole day is the day of its time zone, not the one in UTC", () => {
	const day = { "Is All Day": "true", Timezone: "Europe/Rome" };
	assert.deepEqual(
		md({ Title: "winter", "Due Date": "2026-12-29T23:00:00+0000", ...day }, { Title: "summer", "Due Date": "2026-08-05T22:00:00+0000", ...day }),
		["## Inbox", "- [ ] winter 📅 2026-12-30", "- [ ] summer 📅 2026-08-06"]
	);
});

test("an appointment is due when it begins", () => {
	const [t] = parseTickTick(csv({ Title: "a", "Is All Day": "false", "Start Date": "2026-04-14T10:30:00+0000", "Due Date": "2026-04-14T11:30:00+0000" }));
	const at = new Date("2026-04-14T10:30:00Z");
	assert.equal(t.time, `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`);
});

test("sections, subtasks, checklists, notes and attachments are kept", () => {
	assert.deepEqual(
		md(
			{ Title: "in a column", "Column Name": "live", "Created Time": "2026-01-01" },
			{ Title: "books", taskId: "1", "Column Name": "Not Sectioned", "Created Time": "2026-01-03" },
			{ Title: "two", taskId: "3", parentId: "1", Order: "2" },
			{ Title: "one", taskId: "2", parentId: "1", Order: "-1" },
			{ Title: "list", Kind: "CHECKLIST", Content: "about\r▪done one\r▫open one\r", "Created Time": "2026-01-02" },
			{ Title: "a note", Kind: "NOTE", Content: "![image](6b1979c137b6fa37f3ab3732/3026.jpg)" },
			{ Title: "won't do", Status: "-1", "Completed Time": "2026-05-14T10:58:36+0000", Priority: "3", "List Name": "other" },
		),
		["## Inbox", "- [ ] list", "\tabout", `\t- [x] done one ✅ ${new Date().toLocaleDateString("sv-SE")}`, "\t- [ ] open one",
			"- [ ] books", "\t- [ ] one", "\t- [ ] two", "### Notes", "- [ ] a note", "\t🖼 TickTick: 3026.jpg", "### live", "- [ ] in a column",
			"## other", "- [x] won't do ✅ 2026-05-14"]
	);
});

test("adding again brings only what is new", () => {
	const tasks = parseTickTick(csv({ Title: "a" }, { Title: "a" }, { Title: "b #tag" }, { Title: "c" }));
	const { markdown, count } = tasksToMarkdown(tasks, "- [x] A ✅ 2026-01-01\n- [ ] b #tag 📅 2026-01-02");
	assert.equal(count, 2);
	assert.deepEqual(markdown.split("\n").filter(Boolean), ["## Inbox", "- [ ] a", "- [ ] c"]);
});
