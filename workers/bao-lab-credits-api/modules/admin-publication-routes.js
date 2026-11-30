import {
  fail,
  json,
  readJsonWithLimit,
} from "./http.js";

import {
  prepareAuthorProfileUpdate,
  prepareCharacterPublication,
  base64ToUtf8,
  utf8ToBase64,
  publishError,
} from "./publication-format.js";

import {
  createCharacterPublicationPr,
  githubSettings,
  githubApi,
} from "./github-publication-transport.js";

import {
  createAuthorProfilePr,
} from "./author-profile-publication.js";


import { sha256Hex } from "./crypto.js";

// A review PR may only change the public notice feed.
const NOTICE_PATH = "data/platform-notices.json";
function validateNoticePublication(feed) {
  const invalid=()=>{throw publishError("invalid_notice_feed",400);};
  if(!feed||feed.version!==1||Object.keys(feed).some(k=>!["version","items"].includes(k))||!Array.isArray(feed.items)||feed.items.length>50)invalid();
  const ids=new Set();
  const items=feed.items.map(item=>{
    if(!item||typeof item.id!=="string"||! /^[a-zA-Z0-9_-]{1,80}$/.test(item.id)||ids.has(item.id)
      ||typeof item.title!=="string"||!item.title.trim()||item.title.length>120
      ||typeof item.body!=="string"||!item.body.trim()||item.body.length>4000
      ||typeof item.publishedAt!=="string"||! /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(item.publishedAt)
      ||!Number.isFinite(Date.parse(item.publishedAt))||new Date(item.publishedAt).toISOString().replace(".000Z","Z")!==item.publishedAt
      ||Object.keys(item).some(k=>!["id","title","body","publishedAt"].includes(k)))invalid();
    ids.add(item.id);return {id:item.id,title:item.title,body:item.body,publishedAt:item.publishedAt};
  });
  const result={version:1,items};
  if(JSON.stringify(result,null,2).length+1>250000)invalid();
  return result;
}
async function createPublicNoticeReviewPr(env,body) {
  if(!body||Object.keys(body).some(k=>!["base_digest","feed","public_confirmed"].includes(k))||body.public_confirmed!==true||typeof body.base_digest!=="string"||! /^[0-9a-f]{64}$/.test(body.base_digest))throw publishError("invalid_notice_request",400);
  const feed=validateNoticePublication(body.feed);
  const settings=githubSettings(env);
  if(!settings.configured)throw publishError("github_publish_not_configured",503);
  const readBase=async()=>{
    const ref=await githubApi(env,"/git/ref/heads/"+encodeURIComponent(settings.baseBranch));
    const sha=ref?.object?.sha;
    if(typeof sha!=="string"||! /^[0-9a-f]{40}$/.test(sha))throw publishError("notice_base_unavailable",502);
    const file=await githubApi(env,"/contents/"+NOTICE_PATH+"?ref="+sha);
    if(typeof file?.sha!=="string"||! /^[0-9a-f]{40}$/.test(file.sha))throw publishError("notice_base_unavailable",502);
    return {sha,file};
  };
  const {sha,file}=await readBase();
  let current;
  try{current=validateNoticePublication(JSON.parse(base64ToUtf8(file.content||"")));}catch(_){throw publishError("notice_base_unavailable",502);}
  if(await sha256Hex(JSON.stringify(current))!==body.base_digest)throw publishError("notice_base_changed",409);
  const existing=new Map(current.items.map(item=>[item.id,JSON.stringify(item)]));
  for(const item of feed.items)if(existing.has(item.id)&&existing.get(item.id)!==JSON.stringify(item))throw publishError("notice_id_reused",409);
  if(JSON.stringify(current)===JSON.stringify(feed))throw publishError("notice_no_changes",409);
  const branch="notice/review-"+(await sha256Hex(body.base_digest+":"+JSON.stringify(feed))).slice(0,40);
  // Reserve exactly one branch per draft; don't blindly retry ambiguous writes.
  try{await githubApi(env,"/git/refs",{method:"POST",body:{ref:"refs/heads/"+branch,sha}});}
  catch(error){throw publishError(error?.githubStatus===422?"notice_review_exists_or_reserved":"notice_review_outcome_unknown",error?.githubStatus===422?409:502);}
  try{
    await githubApi(env,"/contents/"+NOTICE_PATH,{method:"PUT",body:{message:"Update public platform notices",content:utf8ToBase64(JSON.stringify(feed,null,2)+"\n"),sha:file.sha,branch}});
    const latest=await readBase();
    if(latest.file.sha!==file.sha)throw publishError("notice_base_changed",409);
  }catch(error){
    try{await githubApi(env,"/git/refs/heads/"+encodeURIComponent(branch),{method:"DELETE"});}catch(_){}
    if(error?.httpStatus)throw error;
    throw publishError("notice_review_prepare_failed",502);
  }
  try{
    const pr=await githubApi(env,"/pulls",{method:"POST",body:{title:"Update official public notices",head:branch,base:settings.baseBranch,body:"Review public notice text and current main before merging. Only the public notice feed changes. No automatic merge."}});
    if(!Number.isSafeInteger(pr?.number)||pr.number<1)throw Error("invalid response");
    return {created:true,pr_number:pr.number,pr_url:"https://github.com/"+settings.fullName+"/pull/"+pr.number,branch};
  }catch(_){throw publishError("notice_review_outcome_unknown",502);}
}

// License terms describe reuse by third parties; they do not alter the
// platform's limited hosting grant in creator-policy.html.
const LICENSE_PERMISSIONS = ["prohibited", "permission_required", "allowed"];
const FALLBACK_AUTHOR_LICENSE = Object.freeze({
  redistribution: "permission_required",
  adaptations: "permission_required",
  commercial_use: "prohibited",
  attribution_required: true
});

function licenseError(code) {
  const error = new Error(code);
  error.httpStatus = 400;
  return error;
}

function validLicenseAuthorId(value) {
  return typeof value === "string" &&
    /^[a-z0-9][a-z0-9_-]{1,63}$/.test(value);
}

function validateLicensePolicy(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw licenseError("invalid_license_policy");
  }
  const keys = ["redistribution", "adaptations", "commercial_use", "attribution_required"];
  if (Object.keys(value).length !== keys.length ||
      Object.keys(value).some(key => !keys.includes(key)) ||
      !LICENSE_PERMISSIONS.includes(value.redistribution) ||
      !LICENSE_PERMISSIONS.includes(value.adaptations) ||
      !LICENSE_PERMISSIONS.includes(value.commercial_use) ||
      typeof value.attribution_required !== "boolean") {
    throw licenseError("invalid_license_policy");
  }
  return Object.fromEntries(keys.map(key => [key, value[key]]));
}

async function ensureLicenseTables(db) {
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS author_license_defaults (" +
    "author_id TEXT PRIMARY KEY, policy_json TEXT NOT NULL, " +
    "revision INTEGER NOT NULL DEFAULT 1, " +
    "updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
  ).run();
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS work_license_submissions (" +
    "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
    "pr_number INTEGER NOT NULL UNIQUE, pr_url TEXT, " +
    "work_id TEXT NOT NULL, author_id TEXT NOT NULL, " +
    "published_version INTEGER NOT NULL, snapshot_json TEXT NOT NULL, " +
    "status TEXT NOT NULL DEFAULT 'pending_review', " +
    "submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
  ).run();
}

async function readAuthorLicense(db, authorId) {
  const row = await db.prepare(
    "SELECT policy_json, revision, updated_at FROM author_license_defaults WHERE author_id = ?"
  ).bind(authorId).first();
  return {
    policy: row ? validateLicensePolicy(JSON.parse(row.policy_json)) : { ...FALLBACK_AUTHOR_LICENSE },
    revision: row ? Number(row.revision) : 0,
    updated_at: row?.updated_at || null,
    saved: Boolean(row)
  };
}

const ADMIN_PUBLICATION_MAX_BODY_BYTES = 26_000_000;

// Admin publication HTTP subroutes.
const WorkerAdminPublicationRoutes = (() => {
async function adminPublicationRoute(
  request,
  path,
  env,
  db
) {
  if (path === "/admin/notices/publish-pr") {
    if(request.method!=="POST"){const denied=fail("method_not_allowed",405);denied.headers.set("allow","POST");return denied;}
    let body;
    try{body=await readJsonWithLimit(request,1_000_000);}
    catch(error){return fail("invalid_notice_request",error?.message==="request_too_large"?413:400);}
    try{return json(await createPublicNoticeReviewPr(env,body),201);}
    catch(error){return error?.httpStatus?fail(error.message,error.httpStatus):fail("notice_review_failed",502);}
  }
  if (path === "/admin/characters/license-submissions") {
    if (request.method !== "GET") {
      const denied = fail("method_not_allowed", 405); denied.headers.set("allow", "GET"); return denied;
    }
    const params = new URL(request.url).searchParams;
    const integer = (name, fallback) => {
      if (!params.has(name)) return fallback;
      const raw = params.get(name);
      if (!/^(0|[1-9][0-9]*)$/.test(raw)) throw licenseError("invalid_submission_cursor");
      const value = Number(raw);
      if (!Number.isSafeInteger(value)) throw licenseError("invalid_submission_cursor");
      return value;
    };
    try {
      const after = integer("after_id", 0), limit = integer("limit", 100);
      let bound = integer("as_of_id", null);
      if (limit < 1 || limit > 200 || (after > 0 && bound === null) || (bound !== null && after > bound)) throw licenseError("invalid_submission_cursor");
      // No CREATE/INSERT/UPDATE, including on a never-initialized database.
      if (bound === null) {
        const max = await db.prepare("SELECT MAX(id) AS max_id FROM work_license_submissions").first();
        bound = max?.max_id ?? 0;
        if (!Number.isSafeInteger(bound) || bound < 0) throw new Error("Invalid range");
      }
      const result = await db.prepare(
        "SELECT id, pr_number, work_id, author_id, published_version, status, submitted_at " +
        "FROM work_license_submissions WHERE id > ? AND id <= ? ORDER BY id ASC LIMIT ?"
      ).bind(after, bound, limit + 1).all();
      if (result?.success === false || !Array.isArray(result?.results)) throw new Error("Invalid query result");
      let previous = after;
      const rows = result.results.map(row => {
        if (!Number.isSafeInteger(row.id) || row.id <= previous || row.id > bound ||
            !Number.isSafeInteger(row.pr_number) || row.pr_number < 1 ||
            typeof row.work_id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,179}$/i.test(row.work_id) ||
            !validLicenseAuthorId(row.author_id) || !Number.isSafeInteger(row.published_version) || row.published_version < 1 ||
            typeof row.status !== "string" || !row.status.trim() || row.status.length > 64 ||
            typeof row.submitted_at !== "string" || row.submitted_at.length > 100) throw new Error("Invalid submission metadata");
        previous = row.id;
        return Object.fromEntries(["id", "pr_number", "work_id", "author_id", "published_version", "status", "submitted_at"].map(key => [key, row[key]]));
      });
      const hasMore = rows.length > limit, page = rows.slice(0, limit);
      return json({ schema_version: 1, rows: page, as_of_id: bound,
        has_more: hasMore, next_after_id: hasMore ? page.at(-1).id : null,
        captured_at: new Date().toISOString() });
    } catch (error) {
      if (error?.httpStatus === 400 && error.message === "invalid_submission_cursor") return fail(error.message, 400);
      if (/no such table: (?:main\.)?work_license_submissions/i.test(String(error?.message))) return fail("publication_submissions_not_initialized", 409);
      return fail("publication_submissions_unavailable", 503);
    }
  }

  if (path === "/admin/authors/license-default" &&
      (request.method === "GET" || request.method === "POST")) {
    try {
      const body = request.method === "POST"
        ? await readJsonWithLimit(request, 4096)
        : null;
      const authorId = request.method === "POST"
        ? body?.author_id
        : new URL(request.url).searchParams.get("author_id");
      if (!validLicenseAuthorId(authorId)) throw licenseError("invalid_author_id");
      await ensureLicenseTables(db);
      if (request.method === "POST") {
        const policy = validateLicensePolicy(body.policy);
        await db.prepare(
          "INSERT INTO author_license_defaults (author_id, policy_json, revision) " +
          "VALUES (?, ?, 1) ON CONFLICT(author_id) DO UPDATE SET " +
          "policy_json = excluded.policy_json, revision = author_license_defaults.revision + 1, " +
          "updated_at = CURRENT_TIMESTAMP"
        ).bind(authorId, JSON.stringify(policy)).run();
      }
      const saved = await readAuthorLicense(db, authorId);
      return json({ author_id: authorId, ...saved });
    } catch (error) {
      if (error?.httpStatus) return fail(error.message, error.httpStatus);
      throw error;
    }
  }

  if (
    path ===
      "/admin/characters/publish-status" &&
    request.method ===
      "GET"
  ) {
    const settings =
      githubSettings(
        env
      );

    return json({
      configured:
        settings
          .configured,

      repository:
        settings
          .fullName,

      base_branch:
        settings
          .baseBranch,

      mode:
        "pull_request_only",
    });
  }

  if (
    path ===
      "/admin/authors/profile-pr" &&
    request.method ===
      "POST"
  ) {
    let prepared;

    try {
      prepared =
        prepareAuthorProfileUpdate(
          await readJsonWithLimit(
            request,
            ADMIN_PUBLICATION_MAX_BODY_BYTES
          )
        );
    }

    catch (error) {
      if (
        error?.httpStatus
      ) {
        return fail(
          error.message,
          error.httpStatus
        );
      }

      throw error;
    }

    try {
      const result =
        await createAuthorProfilePr(
          env,
          prepared
        );

      return json(
        {
          created:
            true,

          ...result,
        },
        201
      );
    }

    catch (error) {
      if (
        error?.httpStatus
      ) {
        return fail(
          error.message,
          error.httpStatus
        );
      }

      throw error;
    }
  }

  if (path === "/admin/characters/publish-pr" && request.method === "POST") {
    let publication;
    let snapshot = null;
    try {
      const body = await readJsonWithLimit(request, ADMIN_PUBLICATION_MAX_BODY_BYTES);
      publication = prepareCharacterPublication(body);
      const mode = body.license_mode || "inherit";
      if (!["inherit", "custom"].includes(mode)) throw licenseError("invalid_license_mode");
      // Never trust a license copied from an imported card.
      delete publication.card.meta.license;
      delete publication.catalogEntry.license;
      if (!publication.authorId && mode === "custom") {
        throw licenseError("author_id_required_for_license");
      }
      if (publication.authorId) {
        await ensureLicenseTables(db);
        const authorDefault = await readAuthorLicense(db, publication.authorId);
        const policy = mode === "custom"
          ? validateLicensePolicy(body.license_policy)
          : authorDefault.policy;
        snapshot = {
          schema_version: 1,
          policy,
          source: mode === "custom" ? "work_override" : "author_default",
          default_revision: authorDefault.revision
        };
        publication.card.meta.license = snapshot;
        publication.catalogEntry.license = snapshot;
      }
    } catch (error) {
      if (error?.httpStatus) return fail(error.message, error.httpStatus);
      throw error;
    }

    try {
      const result = await createCharacterPublicationPr(env, publication);
      let licenseAuditSaved = !snapshot;
      let warning = null;
      if (snapshot) {
        try {
          // PR submission only. Published rights remain the versioned
          // static card/catalog snapshot after the review PR is merged.
          await db.prepare(
            "INSERT INTO work_license_submissions " +
            "(pr_number, pr_url, work_id, author_id, published_version, snapshot_json, status) " +
            "VALUES (?, ?, ?, ?, ?, ?, 'pending_review')"
          ).bind(
            result.pr_number, result.pr_url || "",
            publication.id, publication.authorId,
            Number(result.published_version || 1),
            JSON.stringify(snapshot)
          ).run();
          licenseAuditSaved = true;
        } catch (error) {
          // PR already exists: do NOT return a 500 that invites a duplicate PR.
          warning = "license_audit_write_failed";
        }
      }
      return json({
        created: true,
        ...result,
        license_audit_saved: licenseAuditSaved,
        ...(warning ? { warning } : {})
      }, 201);
    } catch (error) {
      if (error?.httpStatus) return fail(error.message, error.httpStatus);
      throw error;
    }
  }

  return null;
}

  return Object.freeze({
    adminPublicationRoute,
  });
})();

const {
  adminPublicationRoute,
} = WorkerAdminPublicationRoutes;

export {
  WorkerAdminPublicationRoutes,
  adminPublicationRoute,
};
