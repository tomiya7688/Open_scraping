// 全内製部品を実ホスト経路（ComponentRegistry → ComponentWorkerHost.createRunInvoker → invoke）で呼ぶ検査。
// 各部品の manifest.json を registerFromFile で登録し、最初の contract の最初の operation を
// 安全なサンプル入力で実行して、status が succeeded になることを確かめる。
import assert from "node:assert/strict";
import { readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  ComponentRegistry,
  ComponentWorkerHost
} from "../../../packages/host/dist/index.js";

// components/ の絶対パス（このファイルは components/_shared/test/ にある）
const componentsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

// 部品ごとのサンプル入力。キーは部品ディレクトリ名、値は最初の operation の inputs。
// 正しい入力で succeeded になることを期待する。
const SAMPLES = {
  "archive-source": {
    original_url: "https://example.com/a",
    timestamp: "20200101"
  },
  "acquisition-router": {
    routes: [
      { id: "api", cost: 1, capabilities: ["http"] },
      { id: "browser", cost: 5, capabilities: ["http", "javascript"] }
    ],
    required: ["http"],
    failed: []
  },
  "ai-origin-policy": {
    items: [{ id: "a", text: "サンプル" }],
    mode: "keep"
  },
  "ai-text-origin-filter": {
    text: "これはサンプルの文章です。",
    manual_labels: [],
    source_claims: [],
    detector: {
      score: 0.2,
      threshold: 0.8,
      model_id: "sample-detector",
      model_version: "1.0.0",
      language: "ja"
    },
    policy: { unknown_action: "review", source_disclosure_action: "review" }
  },
  "binary-payload-decoder": {
    bytes_base64: "CJYB"
  },
  "composed-tree-walker": {
    tree: {
      tag: "div",
      attrs: {},
      text: "",
      children: [{ tag: "p", attrs: {}, text: "a", children: [] }]
    }
  },
  "cookie-jar-redactor": {
    jar: "example.com\tTRUE\t/\tTRUE\t1900000000\tsid\tsample-value",
    now: 1800000000
  },
  "cdx-response-parser": {
    body: '[["urlkey","timestamp","original","mimetype","statuscode","digest","length"],["com,example)/","20200101000000","https://example.com/","text/html","200","ABC123","1024"],["com,example)/a","20210101120000","https://example.com/a","text/html","404","DEF456","-"]]'
  },
  "data-url-decoder": {
    input: "data:text/plain;base64,aGVsbG8=",
    maxBytes: 1024
  },
  "dataset-layout": {
    name: "sample-dataset",
    version: 1,
    records: [{ id: "r1" }],
    sourceUrls: ["https://example.com/a"],
    snapshotAt: "2026-01-01T00:00:00Z"
  },
  "domain-policy-filter": {
    candidates: ["https://example.com/a", "https://blocked.example.net/b"],
    policy: { allow: ["example.com"], deny: ["blocked.example.net"] }
  },
  "download-pacing": {
    host: "example.com",
    lastRequestAt: 1000,
    minIntervalMs: 500,
    nowMs: 1200
  },
  "dash-mpd-parser": {
    mpd: '<?xml version="1.0"?><MPD><Period><AdaptationSet mimeType="video/mp4"><Representation id="v1" bandwidth="1000" codecs="avc1.42c01e"><SegmentList><SegmentURL media="a.m4s"/></SegmentList></Representation></AdaptationSet></Period></MPD>'
  },
  "exact-duplicate-filter": {
    items: [
      { id: "a", bytes: "aGVsbG8=" },
      { id: "b", bytes: "aGVsbG8=" }
    ]
  },
  "extraction-benchmark-metrics": {
    cases: [{ case_id: "c1", precision: 1, recall: 0.5, f1: 0.6666666666666666 }]
  },
  "extraction-metrics": {
    cases: [{ id: "c1", expected: { title: "A" }, actual: { title: "A" } }]
  },
  "handoff-detector": {
    page: {
      url: "https://example.com/",
      status: 200,
      title: "Example",
      text: "Hello",
      hasPasswordField: false,
      hasCaptchaWidget: false,
      webauthnRequested: false
    }
  },
  "hydration-state-extractor": {
    html: '<html><script id="__NEXT_DATA__" type="application/json">{"props":{}}</script></html>'
  },
  "image-candidate-classifier": {
    candidates: [
      {
        url: "https://e.com/a.png",
        width: 800,
        height: 600,
        mime: "image/png",
        source_kind: "img",
        is_derivative: false
      }
    ]
  },
  "image-filter": {
    items: [{ id: "a", width: 800, height: 600, format: "jpeg", bytes: 50000 }],
    options: { minWidth: 100, minHeight: 100, allowedFormats: ["jpeg", "png"], maxBytes: 1000000 }
  },
  "jsonld-extractor": {
    html: '<html><script type="application/ld+json">{"@context":"https://schema.org","@type":"Thing","name":"Sample"}</script></html>',
    maxBlockBytes: 10000
  },
  "main-content-scorer": {
    blocks: [
      {
        text: "This is a sufficiently long paragraph of sample text for the scorer.",
        linkTextLength: 0,
        tagName: "p"
      }
    ],
    options: {}
  },
  "media-format-registry": {
    candidate: { url: "https://example.com/video.mp4", mime: "video/mp4", extension: "mp4" }
  },
  "media-manifest": {
    text: '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=1280000,RESOLUTION="1280x720"\nlow/index.m3u8\n'
  },
  "meta-search-merger": {
    lists: [[{ rank: 1, title: "t", url: "https://example.com/a", snippet: "" }]]
  },
  "mp4-metadata": {
    data_base64: "AAAAHGZ0eXBpc29tAAACAGlzb21pc28ybXA0MQ=="
  },
  "near-duplicate-filter": {
    items: [
      { id: "a", text: "the quick brown fox jumps over the lazy dog" },
      { id: "b", text: "the quick brown fox jumps over the lazy cat" },
      { id: "c", text: "completely different sentence about cooking pasta" }
    ],
    threshold: 0.5,
    shingleSize: 3
  },
  "network-environment-config": {
    config: { proxy: { url: "http://proxy.example:8080" } }
  },
  "network-response-normalizer": {
    records: [
      {
        url: "https://example.com/api",
        method: "GET",
        status: 200,
        content_type: "application/json",
        body_base64: "e30="
      }
    ]
  },
  "numeric-normalizer": {
    raw: "1,234.5",
    source: "https://example.com/price"
  },
  "output-writer": {
    format: "csv",
    records: [{ value: "a", source: "https://example.com/a" }]
  },
  "profile-validator": {
    profile: { components: [{ component_id: "render-capture-decoder", operations: ["inspect_capture"] }] },
    catalog: { "render-capture-decoder": ["inspect_capture"] }
  },
  "quality-filter": {
    items: [{ id: "a", text: "This is a reasonable sample text with enough length to pass." }],
    rules: {}
  },
  "quality-report": {
    items: [
      {
        id: "a",
        fields: { title: "A" },
        provenance: { source: "https://example.com/a", capturedAt: "2026-01-01T00:00:00Z" }
      }
    ],
    requiredFields: ["title"]
  },
  "query-interpreter": {
    text: "cheap hotels in Tokyo"
  },
  "flow-item-bridge": {
    items: [{ id: "a", bytes: "eyJuYW1lIjoieCJ9" }]
  },
  "record-projector": {
    records: [{ id: "a", name: "x" }],
    ids: ["a"]
  },
  "repeat-record-detector": {
    tree: {
      tag: "ul",
      attrs: {},
      children: [
        { tag: "li", attrs: {}, children: [], text: "a" },
        { tag: "li", attrs: {}, children: [], text: "b" }
      ],
      text: ""
    }
  },
  "cache-export-decoder": {
    entries: [
      {
        url: "https://example.com/a.json",
        status: 200,
        headers: { "content-type": "application/json" },
        body_base64: "eyJhIjoxfQ=="
      }
    ]
  },
  "render-capture-decoder": {
    data_base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAAAAAAAA",
    mime: "image/png"
  },
  "search-planner": {
    total: 10,
    sources: ["site-a", "site-b"],
    weights: [1, 1]
  },
  "selection-combiner": {
    items: [
      {
        id: "a",
        verdicts: { "domain-policy-filter": "keep", "quality-filter": "keep" }
      }
    ],
    mode: "all"
  },
  "search-result-parser": {
    engine: "duckduckgo",
    html: '<html><body><div class="result web-result"><a class="result__a" href="https://example.com/a">Example A</a><a class="result__snippet" href="#">Snippet A.</a></div></body></html>'
  },
  "site-search-config": {
    entries: [{ id: "example", baseUrl: "https://example.com", searchPath: "search?q={q}" }]
  },
  "sse-parser": {
    text: "event: message\ndata: hello\n\n"
  },
  "websocket-frame-decoder": {
    bytes: "gQVoZWxsbw=="
  },
  "microdata-extractor": {
    html: "<div itemscope itemtype=\"https://schema.org/Person\"><span itemprop=\"name\">Ada Lovelace</span></div>"
  },
  "mhtml-reader": {
    text: "MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary=\"b\"\r\n\r\n--b\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\nContent-Location: https://example.com/index.html\r\n\r\n<p>caf=C3=A9</p>\r\n--b--\r\n"
  },
  "hls-playlist-parser": {
    text: "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:10\n#EXTINF:9.009,\nsegment0.ts\n#EXT-X-ENDLIST\n"
  },
  "msgpack-decoder": {
    bytes: "gaFhAQ=="
  },
  "table-normalizer": {
    rows: [
      ["name", "price"],
      ["apple", "100"],
      ["pear", "200"]
    ]
  },
  "video-chunk-planner": {
    segments: [
      { index: 0, duration_ms: 30000, bytes: 1000 },
      { index: 1, duration_ms: 30000, bytes: 1000 },
      { index: 2, duration_ms: 30000, bytes: 1000 }
    ],
    completed_indexes: [0],
    chunk_size_ms: 60000
  },
  "text-extractor": {
    html: "<html><body><p>Hello</p></body></html>"
  },
  "warc-reader": {
    data_base64:
      "V0FSQy8xLjANCldBUkMtVHlwZTogcmVzcG9uc2UNCldBUkMtVGFyZ2V0LVVSSTogaHR0cHM6Ly9leGFtcGxlLmNvbS9hDQpXQVJDLURhdGU6IDIwMjYtMDEtMDFUMDA6MDA6MDFaDQpXQVJDLVJlY29yZC1JRDogPHVybjp1dWlkOjIyMjIyMjIyLTIyMjItMjIyMi0yMjIyLTIyMjIyMjIyMjIyMj4NCkNvbnRlbnQtVHlwZTogdGV4dC9wbGFpbg0KQ29udGVudC1MZW5ndGg6IDUNCg0KaGVsbG8NCg0K"
  },
  "wrapper-repair": {
    tree: {
      tag: "body",
      attrs: {},
      text: "",
      children: [
        { tag: "div", attrs: { class: "price" }, text: "100", children: [] }
      ]
    },
    fingerprint: { tag: "div", classes: ["price"], textHint: "100", path: ["body", "div"] }
  },
  "download-filename-resolver": {
    contentDisposition: "attachment; filename*=UTF-8''%E6%97%A5.txt",
    url: "https://example.com/a/b.csv",
    contentType: "text/plain",
    fallback: "saved"
  },
  "wrapper-fingerprint-matcher": {
    fingerprints: [{ tag: "div", classes: ["price"], text: "100", path: ["body", "div"] }],
    candidates: [
      { tag: "p", classes: ["note"], text: "memo", path: ["body", "p"] },
      { tag: "div", classes: ["price"], text: "100", path: ["body", "div"] }
    ],
    minScore: 0.6
  },
  "webtable-classifier": {
    rows: [
      ["name", "price"],
      ["apple", "100"],
      ["pear", "200"]
    ],
    hasTh: true
  },
  "site-search-url-builder": {
    baseUrl: "https://example.com/search",
    queryParam: "q",
    query: "猫",
    page: 2
  },
  "provenance-consistency-checker": {
    records: [
      { id: "a", sourceUrl: "https://example.com/a", fetchedAt: "2026-01-01T00:00:00Z", fetchId: "f1" }
    ],
    fetches: [{ id: "f1", url: "https://example.com/a", fetchedAt: "2026-01-01T00:00:00Z" }]
  },
  "field-accuracy-metrics": {
    gold: [{ id: "g1", fields: { name: "A", price: "100" } }],
    output: [{ id: "o1", fields: { name: "A", price: "100" } }],
    key: "name",
    provenance_issues: []
  },
  "image-similarity-matcher": {
    "images": [
      {
        "id": "a",
        "width": 640,
        "height": 480,
        "format": "jpeg",
        "hash": "ffffffff00000000"
      },
      {
        "id": "b",
        "width": 320,
        "height": 240,
        "format": "png",
        "hash": "ffffffff00000001"
      },
      {
        "id": "c",
        "width": 800,
        "height": 600,
        "format": "webp",
        "hash": "0000000000ffffff"
      }
    ],
    "threshold": 8,
    "hashBits": 64
  },
  "rdfa-extractor": {
    "html": "<div vocab=\"https://schema.org/\" typeof=\"Person\"><span property=\"name\">Ada Lovelace</span> <a property=\"url\" href=\"https://example.com/ada\">profile</a></div>"
  },
  "selector-breakage-detector": {
    "fingerprints": [
      {
        "tag": "div",
        "classes": [
          "price"
        ],
        "text_hash": "h1",
        "path": [
          "body",
          "main",
          "div"
        ]
      },
      {
        "tag": "h2",
        "classes": [
          "title"
        ],
        "text_hash": "h2",
        "path": [
          "body",
          "h2"
        ]
      }
    ],
    "candidates": [
      {
        "tag": "div",
        "classes": [
          "price",
          "sale"
        ],
        "text_hash": "h9",
        "path": [
          "body",
          "main",
          "div"
        ]
      }
    ],
    "threshold": 0.6
  },
  "boilerplate-block-classifier": {
    "blocks": [
      {
        "text": "ホーム | 製品 | 会社概要 | お問い合わせ",
        "link_text_length": 26,
        "tag": "nav"
      },
      {
        "text": "この記事では、テキストブロックを本文と定型文に分ける考え方を説明します。リンク密度が低い長い段落は本文として扱われます。文字数と読みやすさの両方を見て判断します。",
        "link_text_length": 0,
        "tag": "p"
      },
      {
        "text": "関連記事はこちら",
        "link_text_length": 8,
        "tag": "div"
      },
      {
        "text": "© 2026 Example Inc. All rights reserved.",
        "link_text_length": 0,
        "tag": "footer"
      }
    ],
    "thresholds": {
      "maxLinkDensity": 0.2
    }
  },
  "unit-normalizer": {
    "raw": "1,234.5 kg",
    "source": "表1"
  }
};

/*
{
  "責務": { "listComponents": "components/ 直下で _shared を除き manifest.json を持つ部品名を返す" },
  "処理": [
    "components/ 直下のディレクトリを列挙する",
    "_shared を除外する",
    "manifest.json があるものだけ残し、名前順に並べる"
  ],
  "戻り値": { "names": "部品ディレクトリ名の配列" }
}
*/
function listComponents() {
  return readdirSync(componentsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "_shared")
    .filter((entry) => existsSync(join(componentsDir, entry.name, "manifest.json")))
    .map((entry) => entry.name)
    .sort();
}

/*
{
  "責務": { "snapshot": "登録済み部品から component-binding-snapshot を作る（localName は worker）" },
  "引数": { "registration": "registerFromFile の成功値（RegisteredComponent）" },
  "戻り値": { "snapshot": "createRunInvoker に渡せる snapshot オブジェクト" },
  "補足": [ "host-test と同じ形で、config・bindings は空にする" ]
}
*/
function snapshot(registration) {
  return {
    schema_version: "0.1",
    kind: "component-binding-snapshot",
    flow_id: "host-invoke-test",
    resolved_at: "2026-09-24T00:00:00Z",
    components: {
      worker: {
        implementation: registration.manifest.id,
        version: registration.manifest.version,
        contract: registration.manifest.contracts[0].id,
        manifest_sha256: registration.manifest_sha256,
        config: {},
        required_capabilities: [],
        bindings: {}
      }
    }
  };
}

/*
{
  "責務": { "request": "component.invoke 相当の operation-request を作る" },
  "引数": {
    "operation": "実行する operation 名",
    "inputs": "operation の入力オブジェクト"
  },
  "戻り値": { "request": "invoke に渡す operation-request オブジェクト" }
}
*/
function request(operation, inputs) {
  return {
    schema_version: "0.1",
    kind: "operation-request",
    operation_id: `op-${operation}`,
    run_id: "run-host-invoke",
    node_id: "node",
    component: "worker",
    operation,
    inputs,
    idempotency_key: `key-${operation}`,
    deadline_at: "2099-01-01T00:00:00Z"
  };
}

for (const name of listComponents()) {
  // 部品ごとに、manifest の登録からホスト経由の invoke までを 1 件の検査にする
  test(`${name}: 最初の operation を実ホスト経路で呼ぶと succeeded になる`, async () => {
    const sample = SAMPLES[name];
    assert.ok(sample, `${name} のサンプル入力が SAMPLES に無い`);

    const dir = join(componentsDir, name);
    const registry = new ComponentRegistry();
    // manifest を登録する（packageRoot は部品ディレクトリ）
    const registered = await registry.registerFromFile(join(dir, "manifest.json"), dir);
    assert.equal(
      registered.ok,
      true,
      registered.ok ? "" : JSON.stringify(registered.diagnostics)
    );

    const operation = registered.value.manifest.contracts[0].operations[0];
    // サンプル入力のキーが manifest の入力定義に含まれることを確かめる
    for (const key of Object.keys(sample)) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(operation.inputs, key),
        `${name}.${operation.name} の入力定義に ${key} が無い`
      );
    }

    const invoker = new ComponentWorkerHost(registry).createRunInvoker(
      snapshot(registered.value),
      { run_id: "run-host-invoke", on_event: () => {} }
    );
    try {
      const final = await invoker.invoke(request(operation.name, sample));
      assert.equal(
        final.status,
        "succeeded",
        `${name}.${operation.name} が succeeded にならなかった: ${JSON.stringify(final.error ?? final)}`
      );
    } finally {
      await invoker.shutdown();
    }
  });
}
