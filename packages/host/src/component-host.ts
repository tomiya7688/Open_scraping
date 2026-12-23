import { validateOperationMessage } from "@open-scraping/contracts";
import type { OperationCancel, OperationProgress, OperationRequest, OperationResult } from "@open-scraping/contracts";
import type { FlowInvoker } from "@open-scraping/core";
import type { ComponentBindingSnapshot, ComponentRegistry } from "./registry.js";
import { ProtocolError, WorkerExitedError } from "./protocol.js";
import { HostInvocationError, parseBindingInvocation, requestContentHash, result, terminalStatus } from "./host-invocation.js";
import { openWorkerSession } from "./worker-session.js";
import type {
  ActiveOperation, ComponentWorkerHostOptions, HostOperationEvent, IdempotencyRecord,
  OperationScope, RunInvokerOptions, WorkerSession
} from "./host-types.js";

export type {
  PermissionRequest, PermissionDecision, PermissionResolver, OperationScope,
  HostOperationEvent, ComponentWorkerHostOptions, RunInvokerOptions
} from "./host-types.js";

// RunComponentInvoker uniquely owns active operations and run-scoped cancellation.
export class ComponentWorkerHost {
  readonly #registry: ComponentRegistry;
  readonly #options: ComponentWorkerHostOptions;

  constructor(
    registry: ComponentRegistry,
    options: ComponentWorkerHostOptions = {}
  ) {
    this.#registry = registry;
    this.#options = options;
  }

  readonly #invokers = new Set<WeakRef<RunComponentInvoker>>();

  /**
   * {
   *   "責務": "実行単位の invoker を作る",
   *   "処理": "RunComponentInvoker を作り、pidOfOperation で引けるよう弱参照で記録する",
   *   "引数": { "snapshot": "部品束縛の固定表", "options": "実行単位の設定" },
   *   "戻り値": "作成した RunComponentInvoker"
   * }
   */
  createRunInvoker(
    snapshot: ComponentBindingSnapshot,
    options: RunInvokerOptions
  ): RunComponentInvoker {
    const invoker = new RunComponentInvoker(
      this.#registry,
      snapshot,
      options,
      this.#options
    );
    this.#invokers.add(new WeakRef(invoker));
    return invoker;
  }

  /**
   * {
   *   "責務": "実行中の操作を担当する worker の pid を返す",
   *   "処理": "記録した invoker を順に調べ、operation_id が実行中ならその session.pid を返す。回収済みの弱参照は捨てる",
   *   "引数": { "operation_id": "操作ID" },
   *   "戻り値": "pid。実行中でない、または pid が取れない場合は undefined"
   * }
   */
  pidOfOperation(operation_id: string): number | undefined {
    for (const ref of this.#invokers) {
      const invoker = ref.deref();
      if (invoker === undefined) {
        this.#invokers.delete(ref);
        continue;
      }
      const pid = invoker.pidOfOperation(operation_id);
      if (pid !== undefined) return pid;
    }
    return undefined;
  }
}

export class RunComponentInvoker implements FlowInvoker {
  readonly #registry: ComponentRegistry;
  readonly #snapshot: ComponentBindingSnapshot;
  readonly #runId: string;
  readonly #budgetScopeId: string;
  readonly #onEvent: ((event: HostOperationEvent) => void) | undefined;
  readonly #hostOptions: ComponentWorkerHostOptions;
  readonly #active = new Map<string, ActiveOperation>();
  readonly #idempotency = new Map<string, IdempotencyRecord>();
  #subcallCounter = 0;
  #closed = false;

  constructor(
    registry: ComponentRegistry,
    snapshot: ComponentBindingSnapshot,
    runOptions: RunInvokerOptions,
    hostOptions: ComponentWorkerHostOptions
  ) {
    this.#registry = registry;
    this.#snapshot = snapshot;
    this.#runId = runOptions.run_id;
    this.#budgetScopeId =
      runOptions.budget_scope_id ?? runOptions.run_id;
    this.#onEvent = runOptions.on_event;
    this.#hostOptions = hostOptions;
  }

  invoke(request: OperationRequest): Promise<OperationResult> {
    const scope: OperationScope = {
      cancellation_scope_id: request.operation_id,
      budget_scope_id: this.#budgetScopeId
    };

    return this.#invokeInternal(request, scope);
  }

  async cancel(request: OperationCancel): Promise<void> {
    const validation = validateOperationMessage(request);
    if (!validation.ok) {
      throw new HostInvocationError(
        "INVALID_CANCEL_REQUEST",
        validation.diagnostics[0]?.message ??
          "Cancellation message is invalid"
      );
    }

    const target = this.#active.get(request.operation_id);
    if (!target) return;

    const scopeId = target.scope.cancellation_scope_id;

    for (const active of this.#active.values()) {
      if (active.scope.cancellation_scope_id === scopeId) {
        this.#dispatchCancel(
          active,
          request.reason ?? "cancel_requested"
        );
      }
    }
  }

  /**
   * {
   *   "責務": "実行中の操作を担当する worker の pid を返す",
   *   "処理": "#active から operation_id の操作を引き、session.pid を返す",
   *   "引数": { "operation_id": "操作ID" },
   *   "戻り値": "pid。実行中でない、または pid が取れない場合は undefined"
   * }
   */
  pidOfOperation(operation_id: string): number | undefined {
    const active = this.#active.get(operation_id);
    if (active === undefined) return undefined;
    // session は openWorkerSession が返した読み取り専用の pid を持つ
    return (active.session as WorkerSession & { readonly pid?: number | undefined }).pid;
  }

  async shutdown(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;

    for (const active of this.#active.values()) {
      active.session.peer.terminate(
        new HostInvocationError(
          "HOST_SHUTDOWN",
          "Run component host was shut down",
          true
        )
      );
    }

    await Promise.allSettled(
      [...this.#idempotency.values()].map(
        (record) => record.promise
      )
    );
  }

  #invokeInternal(
    request: OperationRequest,
    scope: OperationScope
  ): Promise<OperationResult> {
    if (this.#closed) {
      return Promise.resolve(
        result(
          request,
          "failed",
          "HOST_CLOSED",
          "Run component host is closed"
        )
      );
    }

    const validation = validateOperationMessage(request);
    if (!validation.ok) {
      return Promise.resolve(
        result(
          request,
          "failed",
          "INVALID_OPERATION_REQUEST",
          validation.diagnostics[0]?.message ??
            "Operation request is invalid"
        )
      );
    }

    if (
      request.run_id !== undefined &&
      request.run_id !== this.#runId
    ) {
      return Promise.resolve(
        result(
          request,
          "failed",
          "RUN_SCOPE_MISMATCH",
          `Request belongs to ${request.run_id}, host belongs to ${this.#runId}`
        )
      );
    }

    const hash = requestContentHash(request);
    const existing = this.#idempotency.get(
      request.idempotency_key
    );

    if (existing) {
      if (existing.content_hash !== hash) {
        return Promise.resolve(
          result(
            request,
            "failed",
            "IDEMPOTENCY_CONFLICT",
            "The same idempotency key was used for different content"
          )
        );
      }

      return existing.promise;
    }

    const promise = this.#invokeFresh(request, scope);
    this.#idempotency.set(request.idempotency_key, {
      content_hash: hash,
      promise
    });

    return promise;
  }

  /**
   * {
   *   "責務": "初回の要求をワーカーで実行する。マニフェスト未宣言のoperationは実行前に拒否する",
   *   "処理": "バインディング確認、operation宣言確認(UNDECLARED_OPERATION)、期限確認、ワーカー起動と実行",
   *   "引数": { "request": "operation要求", "scope": "取消・予算のスコープ" },
   *   "戻り値": "operationの結果(未宣言なら failed)"
   * }
   */
  async #invokeFresh(
    request: OperationRequest,
    scope: OperationScope
  ): Promise<OperationResult> {
    const component =
      this.#snapshot.components[request.component];

    if (!component) {
      return result(
        request,
        "failed",
        "COMPONENT_BINDING_NOT_FOUND",
        `Component binding "${request.component}" is not in the run snapshot`
      );
    }

    // マニフェストに宣言されていない operation はワーカー起動前に拒否する
    const registration = this.#registry.get(
      component.implementation,
      component.version
    );
    if (registration) {
      const contract = registration.manifest.contracts.find(
        (candidate) => candidate.id === component.contract
      );
      const declared =
        contract?.operations.some(
          (operation) => operation.name === request.operation
        ) ?? false;
      if (!declared) {
        return result(
          request,
          "failed",
          "UNDECLARED_OPERATION",
          `Operation "${request.operation}" is not declared by ${component.implementation}@${component.version}`
        );
      }
    }

    if (request.deadline_at !== undefined) {
      const deadline = Date.parse(request.deadline_at);
      if (
        Number.isNaN(deadline) ||
        deadline <= Date.now()
      ) {
        return result(
          request,
          "failed",
          "DEADLINE_EXCEEDED",
          "Operation deadline is invalid or already expired",
          true
        );
      }
    }

    let session: WorkerSession;

    try {
      session = await openWorkerSession(this.#registry, this.#hostOptions, this.#runId, request, component, {
          on_notification: (method, params) => this.#handleNotification(request.operation_id, method, params),
          on_request: (method, params) => this.#handleWorkerRequest(request.operation_id, method, params),
          on_event: (event) => this.#emit(event)
        });
    } catch (error) {
      const hostError =
        error instanceof HostInvocationError
          ? error
          : new HostInvocationError(
              "WORKER_START_FAILED",
              error instanceof Error
                ? error.message
                : String(error),
              true
            );

      return result(
        request,
        "failed",
        hostError.code,
        hostError.message,
        hostError.retryable
      );
    }

    const active: ActiveOperation = {
      request,
      scope,
      session,
      last_progress_sequence: -1,
      cancel_requested: false
    };

    this.#active.set(request.operation_id, active);

    if (request.deadline_at !== undefined) {
      const deadlineMs = Date.parse(request.deadline_at);
      const armDeadline = (): void => {
        const remaining = deadlineMs - Date.now();

        if (remaining <= 0) {
          this.#dispatchCancel(active, "deadline_exceeded");
          return;
        }

        active.deadline_timer = setTimeout(
          armDeadline,
          Math.min(remaining, 2_147_483_647)
        );
      };

      armDeadline();
    }

    const accepted = result(request, "accepted");
    this.#emit({
      type: "accepted",
      request,
      result: accepted,
      scope
    });

    let finalResult: OperationResult;

    try {
      const raw = await session.peer.request(
        "component.invoke",
        {
          request,
          config: component.config,
          bindings: component.bindings,
          scope,
          permission_grants: session.grants
        }
      );

      const validated = validateOperationMessage(raw);

      if (!validated.ok) {
        finalResult = result(
          request,
          "failed",
          "INVALID_OPERATION_RESULT",
          validated.diagnostics[0]?.message ??
            "Worker returned an invalid operation result"
        );
      } else {
        const candidate = raw as OperationResult;

        if (
          candidate.kind !== "operation-result" ||
          candidate.operation_id !== request.operation_id
        ) {
          finalResult = result(
            request,
            "failed",
            "PROTOCOL_RESULT_MISMATCH",
            "Worker result did not match the requested operation"
          );
        } else if (!terminalStatus(candidate.status)) {
          finalResult = result(
            request,
            "failed",
            "NON_TERMINAL_RESULT",
            `Worker resolved invoke with "${candidate.status}"`
          );
        } else {
          finalResult = candidate;
        }
      }
    } catch (error) {
      const code =
        error instanceof ProtocolError
          ? "WORKER_PROTOCOL_ERROR"
          : error instanceof WorkerExitedError
            ? "WORKER_EXITED"
            : error instanceof HostInvocationError
              ? error.code
              : "WORKER_UNAVAILABLE";

      finalResult = result(
        request,
        "termination_unknown",
        code,
        error instanceof Error
          ? error.message
          : String(error),
        true
      );
    } finally {
      if (active.deadline_timer !== undefined) {
        clearTimeout(active.deadline_timer);
      }
      if (active.force_timer !== undefined) {
        clearTimeout(active.force_timer);
      }

      this.#active.delete(request.operation_id);
      session.peer.close();
    }

    this.#emit({
      type: "completed",
      request,
      result: finalResult,
      scope
    });

    return finalResult;
  }

  #handleNotification(
    operationId: string,
    method: string,
    params: unknown
  ): void {
    if (method !== "component.progress") {
      this.#emit({
        type: "diagnostic",
        operation_id: operationId,
        code: "UNKNOWN_NOTIFICATION",
        message: `Ignored worker notification "${method}"`
      });
      return;
    }

    const active = this.#active.get(operationId);
    if (!active) {
      this.#emit({
        type: "diagnostic",
        operation_id: operationId,
        code: "LATE_PROGRESS",
        message: "Ignored progress for an operation that is no longer active"
      });
      return;
    }

    const validation = validateOperationMessage(params);

    if (!validation.ok) {
      active.session.peer.terminate(
        new ProtocolError("Worker sent invalid progress message")
      );
      return;
    }

    const progress = params as OperationProgress;

    if (
      progress.kind !== "operation-progress" ||
      progress.operation_id !== operationId
    ) {
      active.session.peer.terminate(
        new ProtocolError("Worker progress does not match the operation")
      );
      return;
    }

    if (
      progress.sequence <= active.last_progress_sequence
    ) {
      this.#emit({
        type: "diagnostic",
        operation_id: operationId,
        component: active.request.component,
        code: "OUT_OF_ORDER_PROGRESS",
        message: "Ignored duplicate or out-of-order progress"
      });
      return;
    }

    active.last_progress_sequence = progress.sequence;

    this.#emit({
      type: "progress",
      request: active.request,
      progress,
      scope: active.scope
    });
  }

  async #handleWorkerRequest(
    operationId: string,
    method: string,
    params: unknown
  ): Promise<unknown> {
    if (method !== "host.invoke_binding") {
      throw new HostInvocationError(
        "METHOD_NOT_FOUND",
        `Worker may not call host method "${method}"`
      );
    }

    const parsed = parseBindingInvocation(params);
    const parent = this.#active.get(operationId);

    if (
      !parent ||
      parsed.parent_operation_id !== operationId
    ) {
      throw new HostInvocationError(
        "PARENT_OPERATION_NOT_ACTIVE",
        "Binding subcall parent is not active"
      );
    }

    const component =
      this.#snapshot.components[parent.request.component];
    const target = component?.bindings[parsed.binding];

    if (!target) {
      throw new HostInvocationError(
        "BINDING_NOT_RESOLVED",
        `Binding "${parsed.binding}" is not resolved in the run snapshot`
      );
    }

    this.#subcallCounter += 1;
    const childOperationId =
      `${operationId}:sub:${this.#subcallCounter}`;

    const childRequest: OperationRequest = {
      schema_version: "0.1",
      kind: "operation-request",
      operation_id: childOperationId,
      run_id: this.#runId,
      ...(parent.request.node_id === undefined
        ? {}
        : { node_id: parent.request.node_id }),
      component: target.local_name,
      operation: parsed.operation,
      inputs: parsed.inputs,
      idempotency_key:
        `${parent.request.idempotency_key}:${parsed.binding}:${parsed.idempotency_key ?? String(this.#subcallCounter)}`,
      ...(parent.request.deadline_at === undefined
        ? {}
        : { deadline_at: parent.request.deadline_at })
    };

    const childScope: OperationScope = {
      cancellation_scope_id:
        parent.scope.cancellation_scope_id,
      budget_scope_id: parent.scope.budget_scope_id,
      parent_operation_id: operationId
    };

    return this.#invokeInternal(
      childRequest,
      childScope
    );
  }

  #dispatchCancel(
    active: ActiveOperation,
    reason: string
  ): void {
    if (active.cancel_requested) return;
    active.cancel_requested = true;

    const cancel: OperationCancel = {
      schema_version: "0.1",
      kind: "operation-cancel",
      operation_id: active.request.operation_id,
      requested_at: new Date().toISOString(),
      reason
    };

    void active.session.peer
      .request("component.cancel", cancel)
      .catch(() => undefined);

    active.force_timer = setTimeout(() => {
      active.session.peer.terminate(
        new HostInvocationError(
          "WORKER_CANCEL_TIMEOUT",
          "Worker did not finish within the cancellation grace period",
          true
        )
      );
    }, active.session.grace_ms);
  }

  #emit(event: HostOperationEvent): void {
    this.#onEvent?.(event);
  }
}
