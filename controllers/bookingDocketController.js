'use strict';

const crypto = require('crypto');
const { sql } = require('../config/db');
const openMasterPool = require('../utils/masterPool');
const openPool = require('../utils/dynamicPoolManager');

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** POST /api/auth/booking-docket-launch (verifyToken required) */
const createBookingDocketLaunch = async (req, res) => {
  try {
    const user = req.user || {};
    const userId = String(user.userId || '').trim();
    const userGuid = String(user.userGuid || '').trim();
    const clientId = String(user.currentClientId || user.clientId || '').trim();
    const databaseName = String(user.currentDatabase || user.database || '').trim();
    const propertyCode = String(user.currentPropertyCode || user.propertyCode || '').trim();
    const propertyName = String(user.currentPropertyName || user.propertyName || '').trim();
    const branchUnq = user.branchUnq == null ? null : String(user.branchUnq).trim();
    const userGroupId = user.utg == null ? '' : String(user.utg).trim();
    const userName = user.userName == null ? '' : String(user.userName).trim();

    if (!userId || !GUID_RE.test(userGuid) || !GUID_RE.test(clientId) ||
        !databaseName || !propertyCode) {
      return res.status(403).json({ success: false, message: 'Your login does not contain a valid active company identity. Please sign in again.' });
    }

    // Re-check that this JWT identity is still authorized for the selected company.
    const master = await openMasterPool();
    const access = await master.request()
      .input('userGuid', sql.UniqueIdentifier, userGuid)
      .input('clientId', sql.UniqueIdentifier, clientId)
      .input('databaseName', sql.NVarChar(128), databaseName)
      .input('propertyCode', sql.NVarChar(50), propertyCode)
      .query(`
        SELECT TOP (1) CM.unqid, CM.propertycode, CM.propertyname, CM.propertydb
        FROM dbo.MA_UserDatabaseAccess UA
        INNER JOIN dbo.MA_ClientMaster CM ON CM.unqid = UA.ClientId
        WHERE UA.UserGuid = @userGuid
          AND UA.ClientId = @clientId
          AND CM.propertydb = @databaseName
          AND CM.propertycode = @propertyCode
      `);

    if (!access.recordset.length ||
        String(access.recordset[0].propertycode).trim().toLowerCase() !== propertyCode.toLowerCase()) {
      return res.status(403).json({ success: false, message: 'You do not have access to the selected company.' });
    }

    // Confirm the user and branch still exist in the selected company database.
    const company = await openPool(databaseName);
    const userCheck = await company.request()
      .input('userId', sql.NVarChar(100), userId)
      .input('userGuid', sql.NVarChar(36), userGuid)
      .input('branchUnq', sql.NVarChar(100), branchUnq)
      .query(`
        SELECT TOP (1) UTI
        FROM dbo.rh_secut
        WHERE UTI = @userId
          AND CONVERT(NVARCHAR(36), UTUNQID) = @userGuid
          AND (@branchUnq IS NULL OR CONVERT(NVARCHAR(100), BRANCHUNQ) = @branchUnq)
      `);

    if (!userCheck.recordset.length) {
      return res.status(403).json({ success: false, message: 'The user or selected branch is no longer valid in this company.' });
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
    const expiresAtUtc = new Date(Date.now() + 2 * 60 * 1000);
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim().slice(0, 64);

    await master.request()
      .input('tokenHash', sql.Char(64), tokenHash)
      .input('userId', sql.NVarChar(100), userId)
      .input('userName', sql.NVarChar(200), userName)
      .input('userGuid', sql.UniqueIdentifier, userGuid)
      .input('clientId', sql.UniqueIdentifier, clientId)
      .input('databaseName', sql.NVarChar(128), databaseName)
      .input('propertyCode', sql.NVarChar(50), propertyCode)
      .input('propertyName', sql.NVarChar(200), propertyName)
      .input('branchUnq', sql.NVarChar(100), branchUnq)
      .input('userGroupId', sql.NVarChar(100), userGroupId)
      .input('expiresAtUtc', sql.DateTime2, expiresAtUtc)
      .input('createdIp', sql.NVarChar(64), ip)
      .query(`
        INSERT dbo.BookingDocketLaunchTokens
          (TokenHash, UserId, UserName, UserGuid, ClientId, DatabaseName,
           PropertyCode, PropertyName, BranchUnq, UserGroupId, ExpiresAtUtc, CreatedIp)
        VALUES
          (@tokenHash, @userId, @userName, @userGuid, @clientId, @databaseName,
           @propertyCode, @propertyName, @branchUnq, @userGroupId, @expiresAtUtc, @createdIp)
      `);

    return res.status(201).json({
      success: true,
      launchToken: rawToken,
      launchUrl: process.env.BOOKING_DOCKET_LAUNCH_URL || 'https://myautoshop365.com/Booking/BookingDocketLaunch.aspx',
      expiresInSeconds: 120,
    });
  } catch (err) {
    console.error('BOOKING DOCKET LAUNCH ERROR:', err.message);
    return res.status(500).json({ success: false, message: 'Unable to start Booking Docket. Please try again.' });
  }
};

module.exports = { createBookingDocketLaunch };
