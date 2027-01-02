"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const sql = require("mssql");
const openPool = require("../utils/dynamicPoolManager");

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const SP_ACTIONS = {
  "get-enquiry-list": { what: "getenq", response: "rows" },
  "get-max-docket": { what: "maxid", response: "first" },
  "get-branch-list": {
    what: "branch",
    aliases: { userId: "sp_733" },
    response: "rows",
  },
  "get-city-list": {
    what: "city",
    aliases: { state: "sp_859" },
    response: "rows",
  },
  "get-area-list": {
    what: "area",
    aliases: { city: "sp_742" },
    response: "rows",
  },
  "get-area-zip": {
    what: "areazip",
    aliases: { area: "sp_743" },
    response: "data",
  },
  "get-enquiry-data": {
    what: "getenqdata",
    aliases: { enqno: "enqno" },
    response: "data",
  },
  "save-docket-p1": { what: "insert_p1", response: "first" },
  grid: { what: "grid", response: "rows" },
  search: {
    what: "SearchByAlphabet",
    aliases: { search: "sp_740" },
    response: "rows",
  },
  "get-sc-hierarchy": {
    what: "sc",
    aliases: { scUnq: "sp_756" },
    response: "scHierarchy",
  },
  "get-variant-list": {
    what: "new_variant",
    aliases: { model: "sp_749", fuel: "sp_762" },
    response: "rows",
  },
  "get-color-list": {
    what: "new_color",
    aliases: { model: "sp_749" },
    response: "rows",
  },
  "get-sp-code": {
    what: "getspcode",
    aliases: { variant: "sp_732" },
    response: "first",
  },
  "get-source-list": { what: "source", response: "rows" },
  "get-hpn-list": { what: "drophpndata", response: "rows" },
  "get-hpn-branch-list": {
    what: "branchhpndata",
    aliases: { hpn: "sp_775" },
    response: "rows",
  },
  "get-scheme-amount": {
    what: "Scheme_Amount",
    aliases: {
      model: "sp_548",
      variant: "sp_54_4",
      schemeType: "sp_555",
      schemeId: "sp_553",
    },
    response: "first",
  },
  "get-variant-details": {
    // The stored procedure uses this exact (misspelled) action name.
    what: "varinentdetails",
    aliases: {
      variant: "sp_750",
      color: "sp_751",
      docketDate: "sp_737",
      fuel: "sp_762",
      state: "sp_859",
      rtoCity: "sp_839",
    },
    response: "first",
  },
  "save-docket-p2": { what: "update_p2", response: "first" },
  "save-scheme-child": { what: "addschemetochild", response: "first" },
  "get-insurance-company": { what: "inscmpydata", response: "rows" },
  "get-insurance-calculation": {
    what: "inscmpycalculation",
    aliases: {
      company: "sp_817",
      date: "sp_467",
      model: "sp_470",
    },
    response: "dataRows",
  },
  "rto-calculation": {
    what: "rtocalculation",
    aliases: {
      bookingDate: "sp_467",
      exshowroom: "sp_786",
      vehiclecc: "sp_20_28",
      rtotype: "rtotype",
      rtostate: "sp_82_3_1",
      fuel: "sp_82_5_1",
    },
    response: "dataRows",
  },
  "save-docket-p3": { what: "update_p3", response: "first" },
  "get-package-list": {
    what: "Package",
    aliases: { model: "sp_749" },
    response: "rows",
  },
  "get-package-detail": {
    what: "Package_deatil",
    aliases: { packageId: "sp_767" },
    response: "rows",
  },
  "get-category-list": { what: "CATEGORY", response: "rows" },
  warranty: {
    what: "warranty",
    aliases: { variantunq: "sp_750", date: "sp_737" },
    response: "rows",
  },
  "warranty-amount": {
    what: "warranty_amt",
    aliases: { variantunq: "sp_750", warrantyunq: "sp_847" },
    response: "first",
  },
  "sot-amc": {
    what: "sot",
    aliases: { variantunq: "sp_750", date: "sp_737" },
    response: "rows",
  },
  "sot-amc-amount": {
    what: "sot_amt",
    aliases: { variantunq: "sp_750", sotunq: "sp_862" },
    response: "first",
  },
  other: { what: "other", response: "result" },
  "save-docket-p5": { what: "update_p5", response: "first" },
  "save-docket-p6": { what: "update_p6", response: "first" },
  edit: { what: "edit", response: "data" },
  "edit-scheme": {
    what: "editscheme",
    aliases: { sp_732: "sp_73_3_1" },
    response: "rows",
  },
  "update-docket-p1": { what: "update_p1", response: "first" },
  approve: { what: "approve", response: "first" },
  view: { what: "View", response: "data" },
  "view-scheme": {
    what: "viewscheme",
    aliases: { sp_732: "sp_73_3_1" },
    response: "rows",
  },
  "send-whatsapp": { what: "pdf_msg", response: "first" },
  reject: { what: "rejection", response: "first" },
  "send-mail": { what: "mail_msg", response: "first" },
};

const LONG_SP_FIELDS = new Set([
  "sp_741",
  "sp_753",
  "sp_754",
  "sp_755",
  "sp_878",
  "sp_897",
  "sp_934",
]);

const SQL_DATE_FIELDS = new Set([
  "sp_467",
  "sp_737",
  "sp_760",
  "sp_766",
  "sp_767",
]);

class InvalidDocketDateError extends Error {
  constructor(field) {
    super(`Invalid ${field} date. Use DD/MM/YYYY.`);
    this.name = "InvalidDocketDateError";
  }
}

function decodeToken(req) {
  const authorization = req.headers.authorization;
  if (!authorization || !authorization.startsWith("Bearer ")) return null;

  try {
    return jwt.verify(authorization.slice(7), process.env.JWT_SECRET);
  } catch {
    return null;
  }
}

function normalizeText(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return "";
  return String(value).trim();
}

function normalizeSqlDate(value, field) {
  const text = normalizeText(value);
  if (!text) return text;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(text);
  const localMatch = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(text);
  const year = Number(isoMatch ? isoMatch[1] : localMatch?.[3]);
  const month = Number(isoMatch ? isoMatch[2] : localMatch?.[2]);
  const day = Number(isoMatch ? isoMatch[3] : localMatch?.[1]);

  if (
    (!isoMatch && !localMatch) ||
    year < 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    throw new InvalidDocketDateError(field);
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    throw new InvalidDocketDateError(field);
  }

  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${String(year).padStart(4, "0")}`;
}

function getDatabaseName(decoded) {
  return normalizeText(decoded.currentDatabase || decoded.database);
}

async function getRequestContext(req, res) {
  const decoded = decodeToken(req);

  if (!decoded) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return null;
  }

  const databaseName = getDatabaseName(decoded);

  if (!databaseName) {
    res.status(400).json({
      success: false,
      message: "Database not found in token.",
    });
    return null;
  }

  return { decoded, pool: await openPool(databaseName) };
}

function createDocketRequest(pool, what, body, aliases = {}) {
  const request = pool
    .request()
    .input("prefix", sql.NVarChar(50), "rh_")
    .input("what", sql.NVarChar(50), what)
    .input("pageno", sql.NVarChar(50), normalizeText(body.pageno));

  const parameters = {};

  for (const [key, value] of Object.entries(body)) {
    if (/^sp_\d+(?:_\d+)*$/i.test(key)) {
      parameters[key.toLowerCase()] = value;
    }
  }

  for (const [bodyKey, spKey] of Object.entries(aliases)) {
    if (body[bodyKey] !== undefined) {
      parameters[spKey.toLowerCase()] = body[bodyKey];
    }
  }

  if (what === "insert_p1" && !parameters.sp_733) {
    parameters.sp_733 = body.userId || "";
  }

  if (what === "insert_p1" && !parameters.sp_734) {
    parameters.sp_734 = "";
  }

  if (what === "insert_p1" && !parameters.sp_735) {
    parameters.sp_735 = "";
  }

  if (
    ["insert_p1", "update_p1"].includes(what) &&
    !normalizeText(parameters.sp_759)
  ) {
    parameters.sp_759 = parameters.sp_740 || "";
  }

  for (const [name, value] of Object.entries(parameters)) {
    const textValue = normalizeText(value);

    let type;

    switch (name.toLowerCase()) {
      case "sp_770":
      case "sp_869":
      case "sp_771":
        type = sql.NVarChar(50);
        break;

      case "sp_897":
        type = sql.NVarChar(sql.MAX);
        break;

      default:
        type = LONG_SP_FIELDS.has(name)
          ? sql.NVarChar(sql.MAX)
          : name === "alphabet" ||
              name === "partunq" ||
              name === "category" ||
              name === "rtotype"
            ? sql.NVarChar(100)
            : sql.NVarChar(50);
    }

    request.input(
      name,
      type,
      SQL_DATE_FIELDS.has(name.toLowerCase())
        ? normalizeSqlDate(textValue, name)
        : textValue,
    );
  }

  return request;
}

function formatResult(action, mode, result) {
  const rows = result.recordset || [];
  const first = rows[0] || null;

  // HPN and HPN Branch dropdown mapping
  // Stored procedure:
  // value = Name
  // data  = GUID
  //
  // Flutter:
  // value = GUID
  // label = Name

  if (action === "get-hpn-list" || action === "get-hpn-branch-list") {
    return rows.map((row) => ({
      value: normalizeText(row.data),
      label: normalizeText(row.value),
    }));
  }

  switch (mode) {
    case "first":
      return first || {};

    case "data":
      return { data: first };

    case "dataRows":
      return { data: rows };

    case "scHierarchy": {
      const recordsets = result.recordsets || [];

      const valueAt = (index, key) => {
        const row = recordsets[index]?.[0];
        if (!row) return "";

        const entry = Object.entries(row).find(
          ([name]) => name.toLowerCase() === key.toLowerCase(),
        );

        return normalizeText(entry?.[1]);
      };

      const manager = valueAt(3, "HEAD");

      return {
        err: "0",
        sc: valueAt(1, "sc"),
        tl: valueAt(2, "tl"),
        head: manager,
        manager,
        tlunq: valueAt(4, "tlunq"),
        headunq: valueAt(5, "headunq"),
        Level: valueAt(6, "Level"),
      };
    }

    case "result":
      return {
        err: first?.err ?? "0",
        msg: first?.msg ?? "",
        result: rows,
      };

    default:
      return rows;
  }
}

router.post("/city/insert", async (req, res) => {
  const decoded = decodeToken(req);

  if (!decoded) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized",
    });
  }

  const databaseName = getDatabaseName(decoded);

  if (!databaseName) {
    return res.status(400).json({
      success: false,
      message: "Database not found in token.",
    });
  }

  const state = normalizeText(req.body.state).toUpperCase();
  const city = normalizeText(req.body.city).toUpperCase();

  if (!state || !city) {
    return res.status(400).json({
      success: false,
      message: "State and city are required.",
    });
  }

  try {
    const pool = await openPool(databaseName);

    const result = await pool
      .request()
      .input("prefix", sql.NVarChar(50), "rh_")
      .input("what", sql.NVarChar(15), "insert")
      .input("sp_571", sql.NVarChar(50), "")
      .input("sp_572", sql.NVarChar(50), "")
      .input("sp_573", sql.NVarChar(50), decoded.userId || "")
      .input("sp_574", sql.NVarChar(50), "")
      .input("sp_575", sql.NVarChar(50), "")
      .input("sp_576", sql.NVarChar(50), "")
      .input("sp_577", sql.NVarChar(50), state)
      .input("sp_578", sql.NVarChar(50), city)
      .input("pageno", sql.NVarChar(50), "")
      .input("Err", sql.NVarChar(50), "0")
      .execute("A_SP_FOR_CityMaster");

    const err = normalizeText(
      result.recordset?.[0]?.err ?? result.recordset?.[0]?.Err,
    );

    if (err && err !== "0" && !err.toLowerCase().startsWith("save")) {
      return res.status(400).json({ success: false, message: err });
    }

    return res.json({ success: true, message: "City added." });
  } catch (error) {
    console.error("BOOKING DOCKET CITY INSERT ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to add city.",
    });
  }
});

router.post("/area/insert", async (req, res) => {
  const decoded = decodeToken(req);

  if (!decoded) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized",
    });
  }

  const databaseName = getDatabaseName(decoded);

  if (!databaseName) {
    return res.status(400).json({
      success: false,
      message: "Database not found in token.",
    });
  }

  const area = normalizeText(req.body.area).toUpperCase();

  if (!area || !normalizeText(req.body.city)) {
    return res.status(400).json({
      success: false,
      message: "City and area are required.",
    });
  }

  try {
    const pool = await openPool(databaseName);

    const result = await pool
      .request()
      .input("prefix", sql.NVarChar(50), "rh_")
      .input("what", sql.NVarChar(20), "insert")
      .input("sp_151", sql.NVarChar(50), "")
      .input("sp_152", sql.NVarChar(50), "")
      .input("sp_153", sql.NVarChar(50), decoded.userId || "")
      .input("sp_154", sql.NVarChar(50), "")
      .input("sp_155", sql.NVarChar(50), "")
      .input("sp_156", sql.NVarChar(50), "")
      .input("sp_157", sql.NVarChar(50), area)
      .input("sp_158", sql.NVarChar(50), normalizeText(req.body.zip))
      .input("SP_159", sql.NVarChar(50), "")
      .input("SP_160", sql.NVarChar(50), "")
      .input("sp_161", sql.NVarChar(50), normalizeText(req.body.city))
      .input("likeclause", sql.NVarChar(50), "")
      .input("pageno", sql.NVarChar(50), "")
      .input("Err", sql.NVarChar(50), "0")
      .execute("A_SP_FOR_AreaMaster");

    const err = normalizeText(
      result.recordset?.[0]?.err ?? result.recordset?.[0]?.Err,
    );

    if (err && err !== "0" && !err.toLowerCase().startsWith("save")) {
      return res.status(400).json({ success: false, message: err });
    }

    return res.json({ success: true, message: "Area added." });
  } catch (error) {
    console.error("BOOKING DOCKET AREA INSERT ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to add area.",
    });
  }
});

router.post("/get-state-list", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const result = await createDocketRequest(context.pool, "state", {}).execute(
      "A_SP_FOR_Docket_Mod",
    );

    return res.json({
      states: result.recordsets?.[0] || [],
      pa_value: result.recordsets?.[1]?.[0]?.pa_10 ?? "",
    });
  } catch (error) {
    console.error("BOOKING DOCKET STATE LIST ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load states.",
    });
  }
});

router.post("/get-model-list", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const result = await context.pool.request().query(`
      SELECT sp_202 AS value, sp_207 AS label
      FROM rh_sp_20
      WHERE sp_202 IS NOT NULL AND sp_207 IS NOT NULL
      ORDER BY sp_207 ASC
    `);

    return res.json(result.recordset || []);
  } catch (error) {
    console.error("BOOKING DOCKET MODEL LIST ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load vehicle models.",
    });
  }
});

router.post("/get-partname-list", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const result = await context.pool
      .request()
      .input("category", sql.NVarChar(50), normalizeText(req.body.category))
      .query(`
        SELECT ac_32 AS value, ac_37 AS label, ac_38 AS partno,
               ac_45 AS mrp, ac_46 AS qty
        FROM rh_sp_75
        INNER JOIN rh_ac_3 ON rh_sp_75.sp_752 = rh_ac_3.ac_48
        WHERE rh_sp_75.sp_752 = @category
        ORDER BY ac_37 ASC
      `);

    return res.json(result.recordset || []);
  } catch (error) {
    console.error("BOOKING DOCKET PART LIST ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load accessory parts.",
    });
  }
});

router.post("/get-part-detail", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const result = await context.pool
      .request()
      .input("partunq", sql.NVarChar(50), normalizeText(req.body.partunq))
      .query(`
        SELECT TOP 1 ac_32 AS value, ac_37 AS label, ac_38 AS partno,
               ac_45 AS mrp, ac_46 AS qty
        FROM rh_ac_3
        WHERE ac_32 = @partunq
      `);

    return res.json({ data: result.recordset?.[0] || null });
  } catch (error) {
    console.error("BOOKING DOCKET PART DETAIL ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load accessory part details.",
    });
  }
});

router.post("/get-sc-list", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const result = await context.pool.request().query(`
      SELECT
        mcm_14 AS value,
        mcm_15 AS label
      FROM rh_mcm_1
      ORDER BY mcm_15 ASC
    `);

    console.log("SC LIST DATABASE:", context.pool.config.database);

    console.log("SC LIST TOTAL RECORDS:", result.recordset?.length || 0);

    return res.json(result.recordset || []);
  } catch (error) {
    console.error("BOOKING DOCKET SALES CONSULTANTS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

router.post("/get-scheme-type-list", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const result = await context.pool
      .request()
      .input("model", sql.NVarChar(100), normalizeText(req.body.model)).query(`
        SELECT DISTINCT sp_555 AS value, sp_555 AS label
        FROM rh_sp_54
        WHERE sp_555 IS NOT NULL AND sp_548 = @model
        ORDER BY sp_555
      `);

    return res.json(result.recordset || []);
  } catch (error) {
    console.error("BOOKING DOCKET SCHEME TYPES ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load scheme types.",
    });
  }
});

router.post("/get-scheme-name-list", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const result = await context.pool
      .request()
      .input(
        "schemeType",
        sql.NVarChar(100),
        normalizeText(req.body.schemeType),
      )
      .input("model", sql.NVarChar(100), normalizeText(req.body.model)).query(`
        SELECT sp_542 AS value, sp_553 AS label
        FROM rh_sp_54
        WHERE sp_555 = @schemeType AND sp_548 = @model
        ORDER BY sp_553
      `);

    return res.json(result.recordset || []);
  } catch (error) {
    console.error("BOOKING DOCKET SCHEME NAMES ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load scheme names.",
    });
  }
});

router.post("/save-docket-p4", async (req, res) => {
  const context = await getRequestContext(req, res);
  if (!context) return;

  const docketId = normalizeText(req.body.sp_905);

  if (!docketId) {
    return res.status(400).json({
      err: "1",
      msg: "Docket ID is required.",
    });
  }

  const rows = Array.isArray(req.body.grid) ? req.body.grid : [];
  const transaction = new sql.Transaction(context.pool);
  let transactionStarted = false;

  try {
    await transaction.begin();
    transactionStarted = true;

    const updateResult = await createDocketRequest(transaction, "update_p4", {
      sp_905: docketId,
      sp_752: req.body.pkgprice,
      sp_841: req.body.pkg_package,
      sp_842: req.body.pkg_amt,
      sp_844: req.body.pkg_discamt,
      sp_845: req.body.pkg_totalamt,
      sp_846: req.body.oth_pkg_tbamt || 0,
    }).execute("A_SP_FOR_Docket_Mod");

    const updateError = normalizeText(
      updateResult.recordset?.[0]?.err ?? updateResult.recordset?.[0]?.Err,
    );

    if (updateError && updateError !== "0") {
      throw new Error(updateError);
    }

    await new sql.Request(transaction)
      .input("docketId", sql.NVarChar(50), docketId)
      .query("DELETE FROM rh_sp_73_2_child WHERE sp_73_2_1 = @docketId");

    for (const row of rows) {
      await createDocketRequest(transaction, "ins_child2", {
        sp_73_2_1: docketId,
        sp_73_2_3: row.partunq,
        sp_73_2_4: row.qty,
        sp_73_2_5: row.mrp,
        sp_73_2_6: row.total,
      }).execute("A_SP_FOR_Docket_Mod");
    }

    await transaction.commit();

    return res.json({
      err: "0",
      msg: "Accessories saved.",
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error(
          "BOOKING DOCKET P4 ROLLBACK ERROR:",
          rollbackError.message,
        );
      }
    }

    console.error("BOOKING DOCKET P4 SAVE ERROR:", error.message);

    return res.status(500).json({
      err: "1",
      msg: "Unable to save accessories.",
    });
  }
});

async function loadDocketAccessories(pool, docketId) {
  const [mainResult, childResult] = await Promise.all([
    pool.request().input("docketId", sql.NVarChar(50), docketId).query(`
      SELECT TOP 1
        sp_841 AS pkg_package,
        sp_842 AS pkg_amt,
        sp_844 AS pkg_discamt,
        sp_845 AS pkg_totalamt,
        sp_846 AS oth_pkg_tbamt
      FROM rh_sp_73
      WHERE sp_732 = @docketId
    `),

    pool.request().input("docketId", sql.NVarChar(50), docketId).query(`
      SELECT
        sp_73_2_2 AS partunq,
        sp_73_2_3 AS partno,
        sp_73_2_4 AS qty,
        sp_73_2_5 AS mrp,
        sp_73_2_6 AS total
      FROM rh_sp_73_2_child
      WHERE sp_73_2_1 = @docketId
      ORDER BY sp_73_2_3
    `),
  ]);

  return {
    data: mainResult.recordset?.[0] || {},
    grid: childResult.recordset || [],
  };
}

for (const action of ["edit-p4", "view-p4"]) {
  router.post(`/${action}`, async (req, res) => {
    try {
      const context = await getRequestContext(req, res);
      if (!context) return;

      const docketId = normalizeText(req.body.sp_732);

      if (!docketId) {
        return res.status(400).json({
          err: "1",
          msg: "Docket ID is required.",
        });
      }

      const data = await loadDocketAccessories(context.pool, docketId);

      return res.json({
        err: "0",
        ...data,
      });
    } catch (error) {
      console.error(
        `BOOKING DOCKET ${action.toUpperCase()} ERROR:`,
        error.message,
      );

      return res.status(500).json({
        err: "1",
        msg: "Unable to load docket accessories.",
      });
    }
  });
}

router.post("/upload-file", upload.single("file"), async (req, res) => {
  if (!decodeToken(req)) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized",
    });
  }

  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "A file is required.",
    });
  }

  const directoryByType = {
    aadhaar: "a",
    pan: "p",
    gst: "g",
    commitment: "c",
  };

  const subdirectory =
    directoryByType[normalizeText(req.body.docType).toLowerCase()] || "o";

  const uploadDirectory = path.join(__dirname, "..", "uploads", subdirectory);

  const extension = path
    .extname(path.basename(req.file.originalname))
    .slice(0, 16);

  const filename = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}${extension}`;
  const filePath = path.join(uploadDirectory, filename);

  try {
    await fs.promises.mkdir(uploadDirectory, { recursive: true });

    await fs.promises.writeFile(filePath, req.file.buffer, {
      flag: "wx",
    });

    return res.json({
      err: "0",
      filePath: `/uploads/${subdirectory}/${filename}`,
      originalName: path.basename(req.file.originalname),
    });
  } catch (error) {
    console.error("BOOKING DOCKET FILE UPLOAD ERROR:", error.message);

    return res.status(500).json({
      success: false,
      message: "File upload failed.",
    });
  }
});

// Dedicated route for saving Step 2 scheme records
router.post("/save-scheme-child", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const docketId = normalizeText(req.body.sp_73_3_1);
    const schemeType = normalizeText(req.body.sp_73_3_4);
    const schemeName = normalizeText(req.body.sp_73_3_5);
    const schemeAmount = normalizeText(req.body.sp_73_3_6);
    const schemeId = normalizeText(req.body.sp_73_3_7);

    if (!docketId) {
      return res.status(400).json({
        success: false,
        message: "Docket ID is required.",
      });
    }

    if (!schemeType || !schemeName || !schemeId) {
      return res.status(400).json({
        success: false,
        message: "Scheme type, name and ID are required.",
      });
    }

    const schemePayload = {
      sp_73_3_1: docketId,
      sp_73_3_4: schemeType,
      sp_73_3_5: schemeName,
      sp_73_3_6: schemeAmount,
      sp_73_3_7: schemeId,
    };

    console.log("SCHEME DATABASE:", context.pool.config.database);

    console.log("SCHEME PAYLOAD:", schemePayload);

    const result = await createDocketRequest(
      context.pool,
      "addschemetochild",
      schemePayload,
    ).execute("A_SP_FOR_Docket_Mod");

    console.log("SCHEME ROWS AFFECTED:", result.rowsAffected);

    return res.json({
      success: true,
      message: "Scheme saved successfully.",
      docketId: docketId,
      rowsAffected: result.rowsAffected || [],
    });
  } catch (error) {
    console.error("SAVE SCHEME CHILD ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Unable to save scheme.",
    });
  }
});

// Delete all scheme rows for a docket before re-inserting (prevents duplicates on re-save)
router.post("/delete-schemes", async (req, res) => {
  try {
    const context = await getRequestContext(req, res);
    if (!context) return;

    const docketId = normalizeText(req.body.sp_73_3_1);

    if (!docketId) {
      return res.status(400).json({
        success: false,
        message: "Docket ID is required.",
      });
    }

    await context.pool
      .request()
      .input("docketId", docketId)
      .query("DELETE FROM rh_sp_73_child_3 WHERE sp_73_3_1 = @docketId");

    return res.json({
      success: true,
      message: "Schemes deleted successfully.",
    });
  } catch (error) {
    console.error("DELETE SCHEMES ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to delete schemes.",
    });
  }
});

router.post("/:action", async (req, res) => {
  const decoded = decodeToken(req);

  if (!decoded) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized",
    });
  }

  const databaseName = getDatabaseName(decoded);

  if (!databaseName) {
    return res.status(400).json({
      success: false,
      message: "Database not found in token.",
    });
  }

  const action = req.params.action;
  const operation = SP_ACTIONS[action];

  if (!operation) {
    return res.status(404).json({
      success: false,
      message: "Unknown docket operation.",
    });
  }

  try {
    const pool = await openPool(databaseName);

    // Insurance master calculation belongs to the legacy Challan procedure,
    // not A_SP_FOR_Docket_Mod. Keep the original C# parameter contract:
    // sp_817 = insurance company GUID, sp_467 = booking date,
    // sp_470 = vehicle model GUID.
    const procedureName =
      action === "get-insurance-calculation" || action === "rto-calculation"
        ? "A_SP_FOR_Challan_new_mode"
        : "A_SP_FOR_Docket_Mod";

    const result = await createDocketRequest(
      pool,
      operation.what,
      {
        ...req.body,
        userId: decoded.userId || "",
      },
      operation.aliases,
    ).execute(procedureName);

    // insert_p1 returns the new docket GUID in `err` and the customer GUID
    // separately in `err1`. A duplicate customer name is returned as text in
    // `err`, so do not treat every non-empty err value as a successful save.
    if (action === "save-docket-p1") {
      const first = result.recordset?.[0] || {};
      const docketId = normalizeText(first.err ?? first.Err);
      const customerId = normalizeText(first.err1 ?? first.Err1);

      const isGuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          docketId,
        );

      if (!isGuid) {
        return res.status(409).json({
          success: false,
          message:
            docketId || "The stored procedure did not return a docket ID.",
        });
      }

      return res.json({
        success: true,
        docket_unqid: docketId,
        customer_unqid: customerId || null,
      });
    }

    // update_p1 returns the docket ID in `err`; the other staged update
    // branches do not return a recordset when SQL execution succeeds.
    if (action === "update-docket-p1") {
      const first = result.recordset?.[0] || {};
      const docketId = normalizeText(first.err ?? first.Err);

      if (!docketId) {
        return res.status(409).json({
          success: false,
          message: "The stored procedure did not confirm the docket update.",
        });
      }

      return res.json({
        success: true,
        docket_unqid: docketId,
      });
    }

    if (
      [
        "save-docket-p2",
        "save-docket-p3",
        "save-docket-p5",
        "save-docket-p6",
      ].includes(action)
    ) {
      return res.json({
        success: true,
        message: "Step saved.",
      });
    }

    return res.json(formatResult(action, operation.response, result));
  } catch (error) {
    if (error instanceof InvalidDocketDateError) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    console.error(
      `BOOKING DOCKET ${action.toUpperCase()} ERROR:`,
      error.message,
    );

    return res.status(500).json({
      success: false,
      message: `Unable to complete docket operation: ${action}.`,
    });
  }
});

module.exports = router;
