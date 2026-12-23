/**
 * Lexical Scoped Pool Engine (v1.4)
 *
 * Rules:
 * - Whether two Spaces share a pool depends SOLELY on whether they share parentSpaceId.
 * - Sibling Spaces under the same parent share `<parentSpaceId>:shared` for domain entities.
 * - Each Space owns `<spaceId>:local` for private view/UI state.
 * - Independent root Spaces (different rootSpaceId) are 100% physically isolated.
 */

import crypto from "node:crypto";

function nowIso() {
  return new Date().toISOString();
}

function sanitizeTableName(table) {
  return String(table || "notes").replace(/[^a-zA-Z0-9_]/g, "_") || "notes";
}

function parsePoolId(poolId) {
  const str = String(poolId || "");
  const idx = str.lastIndexOf(":");
  if (idx <= 0) {
    return { ownerSpaceId: str, scopeKind: "shared" };
  }
  const ownerSpaceId = str.slice(0, idx);
  const scopeKind = str.slice(idx + 1) === "local" ? "local" : "shared";
  return { ownerSpaceId, scopeKind };
}

/**
 * Build lexical Space context and breadcrumb chain with cycle protection.
 * @param {Record<string, any>} spacesMap
 * @param {string} spaceId
 */
export function buildSpaceContext(spacesMap, spaceId) {
  const space = spacesMap?.[spaceId];
  if (!space) {
    throw new Error(`Space not found: ${spaceId}`);
  }
  const ancestorChain = [];
  const breadcrumbs = [];
  const visited = new Set();
  let cursor = space;
  let rootSpaceId = space.rootSpaceId || space.id;

  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    ancestorChain.push(cursor.id);
    breadcrumbs.unshift({
      id: cursor.id,
      name: cursor.title || cursor.name || cursor.id,
      parentSpaceId: cursor.parentSpaceId ?? null,
    });
    rootSpaceId = cursor.rootSpaceId || cursor.id;
    if (!cursor.parentSpaceId) break;
    const parent = spacesMap[cursor.parentSpaceId];
    if (!parent) break;
    cursor = parent;
  }

  const parentSpaceId = space.parentSpaceId ?? null;
  const parentSharedPoolId = parentSpaceId ? `${parentSpaceId}:shared` : null;
  const localPoolId = `${space.id}:local`;
  const selfSharedPoolId = `${space.id}:shared`;
  const rootPoolId = `${rootSpaceId}:shared`;

  return {
    spaceId: space.id,
    parentSpaceId,
    rootSpaceId,
    ancestorChain,
    breadcrumbs,
    localPoolId,
    selfSharedPoolId,
    parentSharedPoolId,
    rootPoolId,
    poolBinding: {
      localPoolId,
      parentSharedPoolId,
      rootPoolId,
      readOrder: ["local", "parent", "ancestors"],
      writePolicy: {
        domainEntities: "parent_or_self_shared",
        viewState: "local",
      },
    },
  };
}

/**
 * Enforce physical isolation between independent root Space trees.
 * Throws Error with crossRootBlocked=true and statusCode=403 on cross-root access.
 */
export function assertPoolWithinRoot(spacesMap, callerSpaceId, targetPoolId) {
  const caller = spacesMap?.[callerSpaceId];
  if (!caller) {
    const err = new Error(`Caller Space not found: ${callerSpaceId}`);
    err.statusCode = 404;
    throw err;
  }
  const callerRoot = caller.rootSpaceId || caller.id;
  const { ownerSpaceId } = parsePoolId(targetPoolId);
  const owner = spacesMap?.[ownerSpaceId];
  if (!owner) {
    const err = new Error(`Target pool owner Space not found: ${ownerSpaceId} (pool: ${targetPoolId})`);
    err.statusCode = 404;
    throw err;
  }
  const ownerRoot = owner.rootSpaceId || owner.id;
  if (ownerRoot !== callerRoot) {
    const err = new Error(
      `跨根底池隔离拦截：Space「${callerSpaceId}」(root: ${callerRoot}) 禁止访问「${targetPoolId}」(root: ${ownerRoot})。`
    );
    err.crossRootBlocked = true;
    err.statusCode = 403;
    throw err;
  }
  return { ownerSpaceId, ownerRoot, callerRoot };
}

/**
 * Lexical read resolution (never crosses rootSpaceId).
 * @param {{ spaceId: string, parentSpaceId: string | null, rootSpaceId: string, ancestorChain: string[] }} ctx
 * @param {"auto" | "local" | "parent" | "root"} [scope]
 */
export function resolvePoolRead(ctx, scope = "auto") {
  if (scope === "local") return [`${ctx.spaceId}:local`];
  if (scope === "parent") {
    return ctx.parentSpaceId ? [`${ctx.parentSpaceId}:shared`] : [`${ctx.spaceId}:shared`];
  }
  if (scope === "root") return [`${ctx.rootSpaceId}:shared`];
  const chain = Array.isArray(ctx.ancestorChain) && ctx.ancestorChain.length > 0 ? ctx.ancestorChain : [ctx.spaceId];
  return [
    `${ctx.spaceId}:local`,
    ...chain.map((id) => `${id}:shared`),
  ];
}

/**
 * Lexical write resolution.
 * - view_state defaults to current Space's local private pool.
 * - domain_entity defaults to parent's shared pool (or self shared pool if root).
 * @param {{ spaceId: string, parentSpaceId: string | null, rootSpaceId: string }} ctx
 * @param {"domain_entity" | "view_state"} [entityKind]
 * @param {"auto" | "local" | "parent" | "root"} [explicitScope]
 */
export function resolvePoolWrite(ctx, entityKind = "domain_entity", explicitScope = "auto") {
  if (explicitScope === "local") return `${ctx.spaceId}:local`;
  if (explicitScope === "root") return `${ctx.rootSpaceId}:shared`;
  if (explicitScope === "parent") {
    return ctx.parentSpaceId ? `${ctx.parentSpaceId}:shared` : `${ctx.spaceId}:shared`;
  }
  if (entityKind === "view_state") return `${ctx.spaceId}:local`;
  return ctx.parentSpaceId ? `${ctx.parentSpaceId}:shared` : `${ctx.spaceId}:shared`;
}

export function ensureSpacePoolBuckets(scopedPools, spaceId) {
  if (!scopedPools || typeof scopedPools !== "object") return;
  const sharedKey = `${spaceId}:shared`;
  const localKey = `${spaceId}:local`;
  if (!scopedPools[sharedKey] || typeof scopedPools[sharedKey] !== "object") {
    scopedPools[sharedKey] = {};
  }
  if (!scopedPools[localKey] || typeof scopedPools[localKey] !== "object") {
    scopedPools[localKey] = {};
  }
}

/**
 * Query tables across lexical scoped pool buckets.
 */
export function queryScopedPoolBuckets(spacesMap, scopedPools, ctx, table, filter = null, options = {}) {
  const tbl = sanitizeTableName(table);
  const opts = options && typeof options === "object" ? options : {};

  let targetPools;
  if (opts.targetPoolId) {
    assertPoolWithinRoot(spacesMap, ctx.spaceId, opts.targetPoolId);
    targetPools = [String(opts.targetPoolId)];
  } else if (opts.targetSpaceId) {
    const candidate = `${String(opts.targetSpaceId)}:${opts.scope === "local" ? "local" : "shared"}`;
    assertPoolWithinRoot(spacesMap, ctx.spaceId, candidate);
    targetPools = [candidate];
  } else {
    targetPools = resolvePoolRead(ctx, opts.scope || "auto");
  }

  for (const poolId of targetPools) {
    assertPoolWithinRoot(spacesMap, ctx.spaceId, poolId);
  }

  // If highest-priority existing value for this table is an object table, return it directly
  const seenIds = new Set();
  const mergedRows = [];
  const resolvedFrom = [];

  for (const poolId of targetPools) {
    const bucket = scopedPools?.[poolId];
    if (!bucket || !(tbl in bucket)) continue;
    const val = bucket[tbl];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      if (mergedRows.length === 0) {
        return {
          table: tbl,
          rows: [val],
          value: val,
          resolvedFrom: [poolId],
        };
      }
      continue;
    }
    if (Array.isArray(val)) {
      resolvedFrom.push(poolId);
      for (const row of val) {
        const rid = row && typeof row === "object" && row.id !== undefined ? String(row.id) : null;
        if (rid) {
          if (seenIds.has(rid)) continue;
          seenIds.add(rid);
        }
        mergedRows.push(row);
      }
    }
  }

  let rows = mergedRows;
  if (filter && typeof filter === "object") {
    const entries = Object.entries(filter).filter(([, v]) => v !== undefined);
    if (entries.length > 0) {
      rows = mergedRows.filter((row) => entries.every(([k, v]) => row?.[k] === v));
    }
  }

  return {
    table: tbl,
    rows,
    resolvedFrom,
  };
}

/**
 * Upsert a record or object table into the lexically resolved pool bucket.
 */
export function upsertScopedPoolBucket(spacesMap, scopedPools, ctx, table, record = {}, options = {}) {
  const tbl = sanitizeTableName(table);
  const opts = options && typeof options === "object" ? options : {};
  const entityKind = opts.entityKind === "view_state" ? "view_state" : "domain_entity";

  let targetPoolId;
  if (opts.targetPoolId) {
    assertPoolWithinRoot(spacesMap, ctx.spaceId, opts.targetPoolId);
    targetPoolId = String(opts.targetPoolId);
  } else if (opts.targetSpaceId) {
    const candidate = `${String(opts.targetSpaceId)}:${opts.scope === "local" ? "local" : "shared"}`;
    assertPoolWithinRoot(spacesMap, ctx.spaceId, candidate);
    targetPoolId = candidate;
  } else {
    targetPoolId = resolvePoolWrite(ctx, entityKind, opts.scope || "auto");
  }

  assertPoolWithinRoot(spacesMap, ctx.spaceId, targetPoolId);
  if (!scopedPools[targetPoolId] || typeof scopedPools[targetPoolId] !== "object") {
    scopedPools[targetPoolId] = {};
  }

  const bucket = scopedPools[targetPoolId];
  const rec = record && typeof record === "object" && !Array.isArray(record) ? record : {};
  const now = nowIso();
  const current = bucket[tbl];
  const isObjectMode =
    opts.asObject === true ||
    (current && typeof current === "object" && !Array.isArray(current));

  if (isObjectMode) {
    const base = current && typeof current === "object" && !Array.isArray(current) ? current : {};
    const next = {
      ...base,
      ...rec,
      updatedAt: now,
    };
    bucket[tbl] = next;
    return {
      table: tbl,
      poolId: targetPoolId,
      row: next,
      value: next,
    };
  }

  if (!Array.isArray(bucket[tbl])) {
    bucket[tbl] = [];
  }
  const rows = bucket[tbl];
  if (rec.id !== undefined && rec.id !== null) {
    const targetId = String(rec.id);
    const idx = rows.findIndex((r) => String(r?.id) === targetId);
    if (idx !== -1) {
      rows[idx] = {
        ...rows[idx],
        ...rec,
        id: targetId,
        updatedAt: now,
      };
      return {
        table: tbl,
        poolId: targetPoolId,
        row: rows[idx],
      };
    }
  }

  const row = {
    id: rec.id ? String(rec.id) : `row_${crypto.randomUUID().slice(0, 8)}`,
    ...rec,
    createdAt: rec.createdAt || now,
    updatedAt: now,
  };
  rows.push(row);
  return {
    table: tbl,
    poolId: targetPoolId,
    row,
  };
}

/**
 * List dynamically visible tables across the caller's lexical scope (for WorldManifest).
 */
export function listVisibleScopedTables(spacesMap, scopedPools, ctx) {
  const readPools = resolvePoolRead(ctx, "auto");
  const tables = {};
  for (const poolId of readPools) {
    try {
      assertPoolWithinRoot(spacesMap, ctx.spaceId, poolId);
    } catch {
      continue;
    }
    const bucket = scopedPools?.[poolId];
    if (!bucket || typeof bucket !== "object") continue;
    for (const [tbl, val] of Object.entries(bucket)) {
      if (tbl in tables) continue;
      if (Array.isArray(val)) {
        tables[tbl] = {
          kind: "array",
          count: val.length,
          fields: val[0] && typeof val[0] === "object" ? Object.keys(val[0]) : [],
          sourcePoolId: poolId,
        };
      } else if (val && typeof val === "object") {
        tables[tbl] = {
          kind: "object",
          fields: Object.keys(val),
          sourcePoolId: poolId,
        };
      }
    }
  }
  return tables;
}

/**
 * Produce a flat snapshot of visible scoped pool tables (for UI/code_slot sync).
 */
export function getVisibleScopedPoolSnapshot(spacesMap, scopedPools, ctx) {
  const tables = listVisibleScopedTables(spacesMap, scopedPools, ctx);
  const snapshot = {};
  for (const tbl of Object.keys(tables)) {
    const res = queryScopedPoolBuckets(spacesMap, scopedPools, ctx, tbl, null, { scope: "auto" });
    snapshot[tbl] = "value" in res ? res.value : res.rows;
  }
  return snapshot;
}
