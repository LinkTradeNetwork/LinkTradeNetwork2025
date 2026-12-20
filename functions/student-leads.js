// Dedicated, create-only lead intake. Export from the existing functions/index.js.
// Deploy only requestFreeEbook after reviewing configuration and testing.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { createHash, randomInt } = require("node:crypto");

const APP_ID = "1:219091766597:web:9878c199ba17e0ed89c22c";
const TOPICS = new Set([
  "Starting a low-voltage career", "Data / network cabling", "Fiber optics",
  "Security and IP cameras", "Apprenticeship / trade school", "Other / just exploring"
]);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const alreadyExists = (error) => error && (error.code === 6 || error.code === "already-exists");
function validate(data) {
  if (!data || typeof data !== "object" || Array.isArray(data) ||
      typeof data.firstName !== "string" || typeof data.email !== "string" ||
      typeof data.areaOfInterest !== "string" || typeof data.marketingConsent !== "boolean" ||
      data.ageConfirmed !== true) {
    throw new HttpsError("invalid-argument", "Complete all required fields.");
  }
  const firstName = data.firstName.trim();
  const email = data.email.trim().toLowerCase();
  if (!firstName || firstName.length > 80 || /[\u0000-\u001f\u007f]/.test(firstName) ||
      email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !TOPICS.has(data.areaOfInterest)) {
    throw new HttpsError("invalid-argument", "Check your name, email and area of interest.");
  }
  return {firstName, email, areaOfInterest: data.areaOfInterest, marketingConsentRequested: data.marketingConsent};
}

function natalieDb() {
  const name = "natalie-ebook-intake";
  const app = getApps().find((item) => item.name === name) ||
    initializeApp({ projectId: "ltn-marketing-agent" }, name);
  return getFirestore(app);
}

// Durable capacity limits using create-only permissions. No raw IPs or tokens
// are stored. At most 40 accepted reservations per UTC hour across instances;
// a full/contended bucket fails closed. Manual email is always a fallback.
async function reserveCapacity(db, token, now) {
  const hour = Math.floor(now / 3600000);
  const guard = db.collection("ebookRequestGuard");
  // App Check tokens may be reused for legitimate requests in the same browser.
  // Reserve up to five attempts per token per UTC hour using atomic creates;
  // keep the original first slot so a pre-existing reservation still counts.
  // Reserve the token slot first so blocked retries cannot exhaust shared capacity.
  const tokenKey = "token-" + hash(hour + ":" + token);
  let tokenReserved = false;
  for (let slot = 0; slot < 5; slot++) {
    try {
      await guard.doc(slot === 0 ? tokenKey : tokenKey + "-" + slot).create({
        createdAt: FieldValue.serverTimestamp(), type: "token"
      });
      tokenReserved = true;
      break;
    } catch (error) {
      if (!alreadyExists(error)) throw error;
    }
  }
  if (!tokenReserved) throw new HttpsError("resource-exhausted", "Please wait before requesting again.");
  let reserved = false;
  for (const slot of new Set(Array.from({ length: 5 }, () => randomInt(40)))) {
    try {
      await guard.doc("hour-" + hour + "-" + slot).create({
        createdAt: FieldValue.serverTimestamp(), type: "capacity"
      });
      reserved = true;
      break;
    } catch (error) {
      if (!alreadyExists(error)) throw error;
    }
  }
  if (!reserved) throw new HttpsError("resource-exhausted", "Requests are temporarily busy. Please try again later.");
}

exports.requestFreeEbook = onCall({
  region: "us-central1",
  serviceAccount: "ltn-student-registration@linktradenetwork-2dcd1.iam.gserviceaccount.com",
  enforceAppCheck: true,
  cors: ["https://linktradenetwork.com", "https://www.linktradenetwork.com"],
  maxInstances: 2,
  concurrency: 4,
  timeoutSeconds: 20,
  memory: "256MiB"
}, async (request) => {
  if (request.app?.appId !== APP_ID) {
    throw new HttpsError("permission-denied", "Invalid app.");
  }
  const lead = validate(request.data);
  const token = request.rawRequest.get("X-Firebase-AppCheck");
  if (!token || typeof token !== "string" || token.length > 8192) {
    throw new HttpsError("permission-denied", "Invalid app token.");
  }
  const now = Date.now();
  const db = natalieDb();
  try {
    await reserveCapacity(db, token, now);
    // Same email + UTC day creates at most one lead. Duplicate response is
    // indistinguishable from a new lead. Email ownership is NOT verified.
    const day = new Date(now).toISOString().slice(0, 10);
    try {
      await db.collection("studentLeads").doc("ebook-" + hash(day + ":" + lead.email)).create({
        ...lead,
        ageConfirmed: true,
        source: "LTN homepage free e-book",
        createdAt: FieldValue.serverTimestamp(),
        emailVerified: false,
        ebookStatus: "Pending verification",
        followUpStatus: "Awaiting review",
        marketingConsent: false,
        enrollmentStatus: "Not enrolled",
        isTest: lead.email === "student@example.com"
      });
    } catch (error) {
      if (!alreadyExists(error)) throw error;
    }
    return { accepted: true };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    // Do not log student names, email addresses, request tokens or document paths.
    console.error("E-book intake could not save request.");
    throw new HttpsError("unavailable", "Unable to save your request. Try again later or email our team.");
  }
});
