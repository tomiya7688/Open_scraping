import { Ajv2020 } from "ajv/dist/2020.js";
import {
  COMPONENT_MANIFEST_SCHEMA, DATA_REF_SCHEMA, FLOW_CONFIG_SCHEMA, OPERATION_MESSAGE_SCHEMA
} from "./schemas.js";
import type {
  ComponentManifest, ContractDiagnostic, DataRef, FlowConfig, ValidationResult
} from "./types.js";

// Validate wire structure independently from flow semantics.
const ajv = new Ajv2020({
  allErrors: true,
  strict: false
});

const validateFlowSchema = ajv.compile(FLOW_CONFIG_SCHEMA);
const validateManifestSchema = ajv.compile(COMPONENT_MANIFEST_SCHEMA);
const validateDataRefSchema = ajv.compile(DATA_REF_SCHEMA);
const validateOperationSchema = ajv.compile(OPERATION_MESSAGE_SCHEMA);

function schemaDiagnostics(
  errors: readonly {
    instancePath?: string;
    keyword?: string;
    message?: string;
  }[] | null | undefined,
  code = "SCHEMA_INVALID"
): ContractDiagnostic[] {
  return (errors ?? []).map((error) => ({
    code,
    path: error.instancePath || "/",
    message: `${error.keyword ?? "schema"}: ${error.message ?? "validation failed"}`
  }));
}

type SchemaValidator = {
  (value: unknown): boolean;
  errors?: readonly {
    instancePath?: string;
    keyword?: string;
    message?: string;
  }[] | null;
};

// {
//   "責務": "値を再帰的に走査し、自前プロパティとして存在する危険キー（__proto__）の位置を集める",
//   "処理": "明示的スタックで配列・オブジェクトを辿り（深い入力でもスタックを溢れさせない）、キー __proto__ を UNSAFE_KEY 診断にする。循環参照は訪問済み集合で打ち切る。constructor / prototype は正当な設定名になりうるため拒否しない",
//   "引数": "value: 検査対象, path: 起点のJSONポインタ, diagnostics: 診断の追記先",
//   "戻り値": "なし（diagnostics へ追記する）"
// }
function collectUnsafeKeys(
  value: unknown,
  path: string,
  diagnostics: ContractDiagnostic[]
): void {
  // 深い入力でも呼び出しスタックを使わないよう、明示的なスタックで走査する
  const seen = new WeakSet<object>();
  const stack: { node: unknown; path: string }[] = [{ node: value, path }];

  while (stack.length > 0) {
    const { node, path: current } = stack.pop()!;
    if (typeof node !== "object" || node === null || seen.has(node)) continue;
    seen.add(node);

    for (const key of Object.getOwnPropertyNames(node)) {
      const childPath = `${current === "/" ? "" : current}/${key}`;
      if (key === "__proto__") {
        diagnostics.push({
          code: "UNSAFE_KEY",
          path: childPath,
          message: "key __proto__ is not allowed because it can pollute prototypes"
        });
        continue;
      }
      stack.push({ node: (node as Record<string, unknown>)[key], path: childPath });
    }
  }
}

// {
//   "責務": "スキーマ検証の共通処理。危険キーを先に拒否してからスキーマで検証する",
//   "処理": "collectUnsafeKeys で UNSAFE_KEY があれば失敗を返し、なければ validator を実行する",
//   "引数": "validator: コンパイル済み検証関数, value: 検査対象, code: スキーマ違反の診断コード",
//   "戻り値": "ValidationResult<T>"
// }
function validateBySchema<T>(
  validator: SchemaValidator,
  value: unknown,
  code = "SCHEMA_INVALID"
): ValidationResult<T> {
  const unsafe: ContractDiagnostic[] = [];
  collectUnsafeKeys(value, "/", unsafe);
  if (unsafe.length > 0) return { ok: false, diagnostics: unsafe };

  if (validator(value)) {
    return {
      ok: true,
      value: value as T,
      diagnostics: []
    };
  }

  return {
    ok: false,
    diagnostics: schemaDiagnostics(validator.errors, code)
  };
}

export function validateFlowStructure(
  value: unknown
): ValidationResult<FlowConfig> {
  return validateBySchema<FlowConfig>(validateFlowSchema, value);
}
export function validateManifestStructure(value: unknown): ValidationResult<ComponentManifest> {
  return validateBySchema<ComponentManifest>(validateManifestSchema, value, "MANIFEST_SCHEMA_INVALID");
}
export function validateDataRef(value: unknown): ValidationResult<DataRef> {
  const structured = validateBySchema<DataRef>(
    validateDataRefSchema,
    value,
    "DATA_REF_SCHEMA_INVALID"
  );

  if (!structured.ok) return structured;

  if (
    structured.value.lifetime.expires_at !== undefined &&
    Number.isNaN(Date.parse(structured.value.lifetime.expires_at))
  ) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "INVALID_TIMESTAMP",
          path: "/lifetime/expires_at",
          message: "expires_at must be a parseable absolute timestamp"
        }
      ]
    };
  }

  return structured;
}

export function validateOperationMessage(
  value: unknown
): ValidationResult<Record<string, unknown>> {
  return validateBySchema<Record<string, unknown>>(
    validateOperationSchema,
    value,
    "OPERATION_MESSAGE_SCHEMA_INVALID"
  );
}
export function compileInlineSchema(
  schema: Record<string, unknown>,
  path: string,
  diagnostics: ContractDiagnostic[]
) {
  try {
    const inlineAjv = new Ajv2020({
      allErrors: true,
      strict: false
    });
    return inlineAjv.compile(schema);
  } catch (error) {
    diagnostics.push({
      code: "MANIFEST_SCHEMA_INVALID",
      path,
      message: error instanceof Error ? error.message : String(error)
    });
    return undefined;
  }
}
