import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addHabitToFrontmatter, parseCategories, parseHabits, parseSettings, setSettings } from "../src";

const doc = "---\nlink: 0123456789abcdef\nhabits:\n  - id: read\n    name: Read\ncategories:\n  - icon: nf-book\n    name: mind\n---\n\n# Habits $& $1\n";

test("shared settings are written next to the link and leave the rest as it is", () => {
	const md = setSettings(doc, { dayEnd: "04:00", todoSort: "due-asc", overdue: "last" });
	assert.equal(md, doc.replace("habits:", 'dayEnd: "04:00"\ntodoSort: due-asc\noverdue: last\nhabits:'));
	assert.deepEqual(parseSettings(md), { dayEnd: "04:00", todoSort: "due-asc", overdue: "last" });
	assert.equal(parseHabits(md).length, 1);
	assert.equal(parseCategories(md).length, 1);
	assert.equal(setSettings(md, { dayEnd: "04:00" }), md);
	assert.equal(setSettings(md, { dayEnd: "00:00" }), md.replace("04:00", "00:00"));
	assert.deepEqual(parseSettings(addHabitToFrontmatter(md, { id: "run", name: "Run" })), parseSettings(md));
});

test("what isn't a setting, or isn't valid, is not one", () => {
	assert.deepEqual(parseSettings(doc), {});
	assert.deepEqual(parseSettings("---\ndayEnd: soon\nlang: fr\ntoString: x\noverdueNewest: false\n---\n"), { overdueNewest: "false" });
	assert.deepEqual(parseSettings("dayEnd: 04:00\n"), {});
	assert.deepEqual(parseSettings(doc.replace("name: Read", "lang: it")), {});
});

test("a file that is empty or not all here is never written", () => {
	assert.equal(setSettings("", { lang: "it" }), "");
	assert.equal(setSettings("---\nhabits:\n  - id: re", { lang: "it" }), "---\nhabits:\n  - id: re");
	assert.equal(setSettings("# Habits\n", { lang: "it" }), "---\nlang: it\n---\n# Habits\n");
	assert.deepEqual(parseSettings(setSettings(doc.replace(/\n/g, "\r\n"), { lang: "it" })), { lang: "it" });
});
