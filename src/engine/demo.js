// Demo data for any phone number, used only while no real payment source is connected.
// The last digit decides the outcome, so a presenter can pick a number to show any case:
//   0-1 paid, 2-3 processing, 4-5 eKYC pending, 6-7 account not linked, 8-9 name mismatch.
// Every result is marked demo:true so the assistant says out loud that it is demo information.
const BY_DIGIT = [
  "paid", "paid",
  "processing", "processing",
  "returned_ekyc", "returned_ekyc",
  "returned_seeding", "returned_seeding",
  "returned_mismatch", "returned_mismatch",
];

export function demoUserFor(phone) {
  const d = Number(String(phone).slice(-1)) || 0;
  const status = BY_DIGIT[d];
  return { phone, name: "Demo user", scheme: "pm_kisan", status, days: status === "processing" ? 0 : 5 + d, demo: true };
}
