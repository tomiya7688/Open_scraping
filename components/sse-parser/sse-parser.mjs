/*
{
  "責務": { "createSseParser": "text/event-stream のチャンクを連続して受け取り、確定したイベントを返すパーサーを作る" },
  "処理": [
    "未処理の文字列、データ行、イベント種別、最後のイベント ID、retry の状態を内部に保持する",
    "push で受けたチャンクを未処理の文字列へ連結し、完結した行を先頭から順に解釈する",
    "CR は行末として即座に処理し、直後の LF は次のチャンクの先頭でも 1 つの区切りとして読み飛ばす",
    "空行でイベントを確定し、データ行が無ければ確定せず種別だけを捨てる",
    "end で未完結の行と未確定のイベントを捨てる"
  ],
  "引数": { "なし": "引数は取らない" },
  "戻り値": { "parser": "{ push(chunk), end(), retry } を持つオブジェクト" },
  "フィールド": {
    "push(chunk)": "chunk（文字列）を受け取り、このチャンクまでに確定したイベントの配列を返す",
    "end()": "ストリーム終端を通知し、未確定の行とイベントを捨てる（イベントは返さない）",
    "retry": "最後に受け取った有効な retry 値（ミリ秒の整数）。未受信の時は undefined"
  },
  "副作用": "なし（外部への I/O を行わない）",
  "エラー": { "TypeError": "push に文字列以外を渡した時" },
  "補足": [
    "1 つの接続（1 つのストリーム）につき 1 つのパーサーを使う",
    "最後のイベント ID はイベントをまたいで保持し、NUL を含む id は無視する",
    "先頭の BOM（U+FEFF）は最初のチャンクから取り除く"
  ]
}
*/
export function createSseParser() {
  // 行区切りが未確定の文字列（未完成の行を含む）
  let pending = "";
  // 直前のチャンクが CR で終わったため、次の先頭の LF を読み飛ばすかどうか
  let skipLeadingLF = false;
  // 先頭の BOM を確認済みかどうか
  let bomChecked = false;
  // 現在のイベントのデータ行
  let dataLines = [];
  // 現在のイベントの種別（未指定は空文字）
  let eventType = "";
  // 最後に受け取ったイベント ID（イベントをまたいで保持する）
  let lastEventId = "";
  // 最後に受け取った有効な retry 値（ミリ秒）
  let retry;

  /*
  {
    "責務": { "dispatchEvent": "溜めたデータ行からイベントを確定し、バッファを初期化する" },
    "処理": [
      "データ行が無ければ、種別だけを捨てて null を返す",
      "データ行を改行で連結し、種別が空なら message とする",
      "イベント ID は確定時点の最後の ID を使う"
    ],
    "戻り値": { "event": "{ event, data, id } または、確定しない時は null" }
  }
  */
  function dispatchEvent() {
    if (dataLines.length === 0) {
      eventType = "";
      return null;
    }
    const event = {
      event: eventType === "" ? "message" : eventType,
      data: dataLines.join("\n"),
      id: lastEventId
    };
    dataLines = [];
    eventType = "";
    return event;
  }

  /*
  {
    "責務": { "processLine": "1 行を解釈し、空行ならイベントを確定する" },
    "処理": [
      "空行はイベントの確定として dispatchEvent に任せる",
      "コロンで始まる行はコメントとして無視する",
      "コロンの前をフィールド名、後を値とし、値の先頭の 1 個の空白を取り除く",
      "event, data, id, retry を反映し、それ以外のフィールドは無視する"
    ],
    "引数": { "line": "行区切りを除いた 1 行の文字列" },
    "戻り値": { "event": "確定したイベント、または null" }
  }
  */
  function processLine(line) {
    if (line === "") return dispatchEvent();
    // コメント行は読み捨てる
    if (line.startsWith(":")) return null;

    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);

    if (field === "event") {
      eventType = value;
    } else if (field === "data") {
      dataLines.push(value);
    } else if (field === "id") {
      // NUL を含む ID は仕様により無視する
      if (!value.includes("\u0000")) lastEventId = value;
    } else if (field === "retry") {
      // 数字だけの値のみ有効にする
      if (/^[0-9]+$/.test(value)) retry = Number(value);
    }
    return null;
  }

  /*
  {
    "責務": { "consume": "text から完結した行を取り出して processLine に渡し、確定したイベントを返す" },
    "処理": [
      "先頭から CR または LF を探す",
      "CRLF は 1 つの区切りとして扱い、CR の直後で文字列が終わる時は skipLeadingLF を立てる",
      "区切りまでを行として processLine に渡す",
      "最後の未完結の部分は pending に残す"
    ],
    "引数": { "text": "pending に連結済みの文字列" },
    "戻り値": { "events": "このときに確定したイベントの配列" },
    "副作用": { "pending": "未完結の部分で置き換える", "skipLeadingLF": "末尾の CR の時に true にする" }
  }
  */
  function consume(text) {
    const events = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c !== "\r" && c !== "\n") continue;

      const line = text.slice(start, i);
      let next = i + 1;
      if (c === "\r") {
        if (i + 1 === text.length) skipLeadingLF = true;
        else if (text[i + 1] === "\n") next = i + 2;
      }
      const event = processLine(line);
      if (event !== null) events.push(event);
      i = next - 1;
      start = next;
    }
    pending = text.slice(start);
    return events;
  }

  return {
    /*
    {
      "責務": { "push": "チャンクを受け取り、そこまでに確定したイベントを返す" },
      "処理": [
        "pending にチャンクを連結する",
        "初回のみ先頭の BOM を取り除く",
        "consume で完結した行を処理する"
      ],
      "引数": { "chunk": "text/event-stream の一部（文字列）" },
      "戻り値": { "events": "{ event, data, id } の配列" },
      "エラー": { "TypeError": "chunk が文字列でない時" }
    }
    */
    push(chunk) {
      if (typeof chunk !== "string") throw new TypeError("chunk は文字列である必要があります");
      let text = pending + chunk;
      if (text.length > 0) {
        // 前のチャンクが CR で終わっていれば、先頭の LF は同じ区切りの一部として捨てる
        if (skipLeadingLF && text[0] === "\n") text = text.slice(1);
        skipLeadingLF = false;
        if (!bomChecked) {
          bomChecked = true;
          if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
        }
      }
      return consume(text);
    },

    /*
    {
      "責務": { "end": "ストリーム終端を通知し、未確定の状態を捨てる" },
      "処理": [
        "行末の無い未完結の行を捨てる",
        "未確定のデータ行と種別を捨てる（最後のイベント ID と retry は保持する）",
        "次の LF を読み飛ばす状態を解除する"
      ],
      "戻り値": { "result": "なし（undefined）。確定するのは push 時点で行われている" },
      "副作用": { "内部状態": "pending とデータ行と種別と skipLeadingLF を初期化する" }
    }
    */
    end() {
      pending = "";
      dataLines = [];
      eventType = "";
      skipLeadingLF = false;
    },

    /*
    {
      "責務": { "retry": "最後に受け取った有効な retry 値を返す" },
      "戻り値": { "retry": "ミリ秒の整数、または未受信時は undefined" }
    }
    */
    get retry() {
      return retry;
    }
  };
}

/*
{
  "責務": { "parseSse": "完全な text/event-stream の文字列を一度に解析し、確定したイベントの配列を返す" },
  "処理": [
    "createSseParser で新しいパーサーを作る",
    "text を push して確定したイベントを返す",
    "最後に end で未確定の状態を捨てる"
  ],
  "引数": { "text": "text/event-stream の全文（文字列）" },
  "戻り値": { "events": "{ event, data, id } の配列。event は未指定なら message" },
  "エラー": { "TypeError": "text が文字列でない時" },
  "補足": [ "retry は戻り値に含めない。必要なら createSseParser の retry を使う" ]
}
*/
export function parseSse(text) {
  const parser = createSseParser();
  const events = parser.push(text);
  parser.end();
  return events;
}
