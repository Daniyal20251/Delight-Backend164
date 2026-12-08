import mongoose from "mongoose";

// Ek seller ke kayi devices ho sakte hain (phone + APK + laptop)
const pushSubscriptionSchema = new mongoose.Schema(
  {
    sellerPhone: { type: String, required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    userAgent: { type: String, default: "" },
  },
  { timestamps: true }
);

export default mongoose.model("PushSubscription", pushSubscriptionSchema);
