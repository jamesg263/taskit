// Sends switchflow sign-in codes from your Gmail account.
// 1) script.google.com > New project > paste this file.  2) Replace SECRET with a long random text.
// 3) Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone.  4) Copy the /exec URL.
const SECRET = "CHANGE-ME";

function doPost(e) {
  let b = {};
  try { b = JSON.parse(e.postData.contents); } catch (err) {}
  if (SECRET === "CHANGE-ME" || b.secret !== SECRET || !/^\d{6}$/.test(b.code)) return ContentService.createTextOutput("no");
  MailApp.sendEmail(b.to, "Your switchflow code: " + b.code,
    "Your switchflow sign-in code is " + b.code + "\n\nIt works once and expires in 10 minutes. If you didn't ask for it, ignore this email.",
    { name: "switchflow" });
  return ContentService.createTextOutput("ok");
}
