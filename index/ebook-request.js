// Only load App Check when a visitor actually submits, to avoid unnecessary assessments.
const firebaseConfig = {
  apiKey: "AIzaSyAVlM1EtPtMMO6A_u1XUnWO2ie3E2liY6c",
  authDomain: "linktradenetwork-2dcd1.firebaseapp.com",
  projectId: "linktradenetwork-2dcd1",
  storageBucket: "linktradenetwork-2dcd1.firebasestorage.app",
  messagingSenderId: "219091766597",
  appId: "1:219091766597:web:9878c199ba17e0ed89c22c"
};
const siteKey = "6Le78UouAAAAAH8cFHMkGkz1P4rsGCyfYHqzXZw9";
const form = document.getElementById("studentInterest");
const button = document.getElementById("requestDirect");
const status = document.getElementById("interestStatus");
let callablePromise;
function track(event) {
  // Analytics is optional: a tracker error must never change fulfillment status.
  try {
    if (typeof window.gtag === "function") {
      window.gtag("event", event, { placement: "ebook_form", send_to: "G-6CYFMPH84F" });
    }
  } catch (_) { /* the request outcome is determined only by Firebase */ }
}
function getCallable() {
  if (!callablePromise) {
    callablePromise = Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app-check.js"),
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-functions.js")
    ]).then(([appSdk, checkSdk, functionsSdk]) => {
      const existing = appSdk.getApps().find(app => app.name === "ltn-ebook-request");
      const app = existing || appSdk.initializeApp(firebaseConfig, "ltn-ebook-request");
      if (!existing) {
        checkSdk.initializeAppCheck(app, {
          provider: new checkSdk.ReCaptchaEnterpriseProvider(siteKey),
          isTokenAutoRefreshEnabled: false
        });
      }
      const functions = functionsSdk.getFunctions(app, "us-central1");
      return functionsSdk.httpsCallable(functions, "requestFreeEbook", { timeout: 25000 });
    }).catch(error => { callablePromise = undefined; throw error; });
  }
  return callablePromise;
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (button.disabled || !form.reportValidity()) return;
  button.disabled = true;
  button.textContent = "Submitting request...";
  status.textContent = "Submitting securely. Please wait.";
  try {
    const send = await getCallable();
    const result = await send({
      firstName: document.getElementById("interestName").value.trim(),
      email: document.getElementById("interestEmail").value.trim(),
      areaOfInterest: document.getElementById("interestTopic").value,
      ageConfirmed: document.getElementById("interestAge").checked,
      marketingConsent: document.getElementById("interestConsent").checked
    });
    if (result.data?.accepted !== true) throw new Error("Not accepted");
    form.reset();
    status.textContent = "Request received! We will email your free e-book automatically. Requests are processed throughout the day. No confirmation code is required.";
    track("ltn_free_ebook_request_received");
  } catch (error) {
    const message = typeof error?.message === "string" ? error.message : "";
    if (error?.code === "functions/resource-exhausted") {
      status.textContent = message.includes("Please wait before requesting again")
        ? "This browser has recently submitted a request. If your earlier request was received, check your inbox. Otherwise try again in an hour or contact our team below."
        : "Requests are temporarily busy. Please try again later or contact our team below.";
    } else {
      status.textContent = "We could not confirm your request. Please try again later or use the email link below.";
    }
    track("ltn_free_ebook_request_unconfirmed");
  } finally {
    button.disabled = false;
    button.textContent = "Request My FREE E-Book";
  }
});
button.disabled = false;
