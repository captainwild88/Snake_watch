import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadContacts() {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(repoRoot, "site", "data", "contacts.js"), "utf8"), context);
  return context.window.SNAKE_WATCH_CONTACTS;
}

// Keep this in step with toTel in site/js/app.js.
function toTel(number) {
  const digits = String(number).replace(/\D/g, "");
  if (digits.startsWith("61")) return "+" + digits;
  if (digits.startsWith("0")) return "+61" + digits.slice(1);
  return "+61" + digits;
}

test("catcher list is complete and in the published order", () => {
  const contacts = loadContacts();
  assert.equal(contacts.length, 6);
  assert.equal(contacts[0].name, "Jaydes Reptile Removal");
  assert.equal(contacts[0].person, "Jayde Hoffman");
  assert.equal(contacts[0].badge, "Shire recommended");
  assert.equal(contacts[0].email, "jfalconer90@gmail.com");
  assert.equal(contacts[1].name, "Jyden's Reptile Removals");
  assert.equal(contacts[1].email, "jydensreptileremovals@gmail.com");
  assert.match(contacts[1].hours, /24\/7/);
  assert.match(contacts[2].name, /Hope's Snake Catching/);
  assert.match(contacts[2].note, /insured/i);
  assert.equal(contacts[3].phones.length, 2);
  assert.match(contacts[3].phones[0].label, /Andrew/);
  assert.match(contacts[3].phones[1].label, /Stuart/);
  assert.match(contacts[4].fees, /\$50 per half hour/);
  assert.match(contacts[4].fees, /\$2\.50 per km/);
  assert.equal(contacts[5].referrer, true);
  assert.match(contacts[5].note, /do not remove snakes/i);
  assert.match(contacts[5].hours, /Mon-Fri 8am-5pm/);

  const expected = [
    "+61448809535",
    "+61488278606",
    "+61476223788",
    "+61427753231",
    "+61490103128",
    "+61488075192",
    "+61896227267",
  ];
  const tels = contacts.flatMap((person) => person.phones.map((phone) => toTel(phone.number)));
  assert.deepEqual([...tels], expected);
  const app = fs.readFileSync(path.join(repoRoot, "site", "js", "app.js"), "utf8");
  assert.match(app, /return "\+61" \+ digits\.slice\(1\)/);
});
