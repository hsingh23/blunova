import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const pages = [
  ...readdirSync(root),
  ...readdirSync(new URL("properties/", root)).map((f) => `properties/${f}`),
].filter((f) => f.endsWith(".html"));

const localTarget = (page, url) => {
  const path = decodeURIComponent(
    url.replace("https://blunovainc.com", "").split(/[?#]/)[0]
  );
  return path.startsWith("/")
    ? path.slice(1)
    : posix.join(posix.dirname(page), path);
};

for (const page of pages) {
  const html = read(page);

  test(`${page}: links and images point at files that exist`, () => {
    const markup = html.replace(/<script\b.*?<\/script>/gs, "");
    for (const [, url] of markup.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      // [link] and [image] are filled in by Mavo
      if (/^(https?:|mailto:|\[)/.test(url)) continue;
      assert.notEqual(url, "#", "placeholder link");
      if (url.startsWith("#")) {
        assert.ok(html.includes(`id="${url.slice(1)}"`), url);
        continue;
      }
      const target = localTarget(page, url);
      assert.ok(target === "" || existsSync(new URL(encodeURI(target), root)), url);
    }
  });

  test(`${page}: every div is closed`, () => {
    const markup = html.replace(/<script\b.*?<\/script>|<!--.*?-->/gs, "");
    assert.equal(
      markup.match(/<div\b/g).length,
      markup.match(/<\/div>/g).length
    );
  });

  test(`${page}: structured data is valid`, () => {
    const blocks = html.matchAll(
      /<script type="application\/ld\+json">(.*?)<\/script>/gs
    );
    for (const [, json] of blocks) {
      JSON.parse(json);
      for (const [url] of json.matchAll(/https:\/\/blunovainc\.com\/[^"]+\.(?:jpe?g|png|webp)/gi)) {
        assert.ok(existsSync(new URL(encodeURI(localTarget(page, url)), root)), url);
      }
      assert.doesNotMatch(json, /Nashville|555-0/);
    }
  });
}

test("the properties page links to every home", () => {
  const html = read("properties.html");
  for (const page of pages.filter((p) => p.startsWith("properties/"))) {
    assert.ok(html.includes(`href="./${page}"`), page);
  }
});

const submitContactForm = (message) => {
  const script = read("contact.html").match(
    /<!-- Spam Filter Script -->\s*<script>(.*?)<\/script>/s
  )[1];
  const elements = { message: { value: message }, "spam-notice": { hidden: true } };
  let onSubmit;
  runInNewContext(script, {
    document: {
      addEventListener: (_type, ready) => ready(),
      querySelector: () => ({ addEventListener: (_type, fn) => (onSubmit = fn) }),
      getElementById: (id) => elements[id],
    },
  });
  let blocked = false;
  onSubmit({
    preventDefault: () => (blocked = true),
    stopPropagation() {},
    stopImmediatePropagation() {},
  });
  return { blocked, noticeShown: !elements["spam-notice"].hidden };
};

test("the spam filter lets renters through", () => {
  for (const message of [
    "I work in marketing at the university and need a room from May.",
    "Moving from Seoul, is Cherry Grove free?",
    "Is this an investment property or do the owners live nearby?",
  ]) {
    assert.deepEqual(submitContactForm(message), { blocked: false, noticeShown: false });
  }
});

test("the spam filter stops ads and says so", () => {
  for (const message of [
    "We offer SEO services for your website",
    "Get on Google's 1st page with pay per click",
  ]) {
    assert.deepEqual(submitContactForm(message), { blocked: true, noticeShown: true });
  }
});
