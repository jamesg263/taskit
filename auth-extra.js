// "Continue with Google", shared by the log-in and sign-up pages. Google is the only sign-in offered here.
(() => {
    const GOOGLE_ICON = `<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
    const form = document.getElementById("login-form") || document.querySelector("form");
    if (!form || typeof auth === "undefined") return;

    const box = document.createElement("div");
    box.className = "alt";
    box.innerHTML = `<div class="alt-or"><span>or</span></div>
<button type="button" id="alt-google">${GOOGLE_ICON}<span>Continue with Google</span></button>
<p class="alt-msg" role="alert"></p>
<p class="alt-note">By continuing with Google, you confirm you are 18 or older and agree to the <a href="terms.html">Terms</a> and <a href="policy.html">Privacy Policy</a>.</p>`;
    form.after(box);
    const btn = box.querySelector("#alt-google"), msg = box.querySelector(".alt-msg");

    const remember = document.getElementById("remember");
    const persist = () => auth.setPersistence(remember && !remember.checked ? firebase.auth.Auth.Persistence.SESSION : firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
    persist();
    if (remember) remember.addEventListener("change", persist);

    // first sign-in: save the same records the password sign-up saves
    async function saveFirstVisit(user) {
        try {
            const root = db.collection("users").doc(user.uid), ts = firebase.firestore.FieldValue.serverTimestamp();
            const [u, consent, profile] = await Promise.all([root.get(), root.collection("meta").doc("consent").get(), root.collection("meta").doc("profile").get()]);
            const writes = [];
            if (!u.exists) writes.push(root.set({ email: user.email, createdAt: ts }));
            if (!consent.exists) writes.push(root.collection("meta").doc("consent").set({ adult: true, terms: ts }));
            if (!profile.exists && user.displayName) writes.push(root.collection("meta").doc("profile").set({ name: user.displayName.slice(0, 60), bio: "", photo: "" }, { merge: true }));
            await Promise.all(writes);
        } catch (e) { console.error("Could not save profile:", e); }
        location.href = "index.html";
    }

    btn.onclick = async () => {
        holdRedirect = true; msg.textContent = ""; btn.disabled = true;
        try {
            const cred = await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());   // opened straight from the tap
            await saveFirstVisit(cred.user);
        } catch (e) {
            holdRedirect = false; btn.disabled = false;
            msg.textContent = e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request" ? ""
                : e.code === "auth/popup-blocked" ? "Your browser blocked the Google window. Allow pop-ups and try again."
                : e.code === "auth/operation-not-allowed" ? "Google sign-in isn't switched on yet."
                : "Google sign-in didn't work. Please try again.";
        }
    };
})();
