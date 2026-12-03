import express from "express";
import { storage } from "../../storage";
import { requireAdmin } from "../../middleware/roles";
import { stripe } from "../../stripe";

const router = express.Router();

// ==================== ADMIN DISCOUNT CODES ROUTES ====================

// Get all discount codes (admin only)
router.get("/api/admin/discount-codes", requireAdmin, async (req, res) => {
  try {
    const codes = await storage.getAllDiscountCodes();
    res.json(codes);
  } catch (error) {
    console.error("Get discount codes error:", error);
    res.status(500).json({ error: "Failed to get discount codes" });
  }
});

// Create a new discount code (admin only)
//
// Closed off deliberately. Discount codes are only ever applied and counted
// inside the Stripe checkout webhook, and web purchasing has been retired —
// subscriptions are sold as in-app purchases through the App Store and Play
// Store via RevenueCat, which never sees these codes. A code created here
// would reduce nobody's price, so the form used to accept input and produce
// something inert.
//
// Listing, deactivating and deleting stay available for the grandfathered
// Stripe subscribers who still have live codes.
router.post("/api/admin/discount-codes", requireAdmin, async (req, res) => {
  try {
    const userId = req.userId!;
    const { code, percentOff, description, maxUses, validFrom, validUntil, isActive } = req.body;

    // 410 Gone rather than 403: the capability existed and has been withdrawn.
    // ALLOW_LEGACY_STRIPE_DISCOUNTS=true reopens it if a grandfathered Stripe
    // subscriber genuinely needs a new code.
    if (process.env.ALLOW_LEGACY_STRIPE_DISCOUNTS !== "true") {
      return res.status(410).json({
        error:
          "Discount codes only apply to Stripe web checkout, which has been retired. " +
          "A code created here would not reduce anyone's price. Use promotional offers " +
          "in App Store Connect and promo codes in Google Play Console instead, or set a " +
          "user's trial end date forward in the Users tab to give one person free access.",
        code: "DISCOUNTS_LEGACY_ONLY",
      });
    }

    if (!code || !percentOff) {
      return res.status(400).json({ error: "Code and percentage are required" });
    }

    if (percentOff < 1 || percentOff > 100) {
      return res.status(400).json({ error: "Percentage must be between 1 and 100" });
    }

    // Check if code already exists
    const existing = await storage.getDiscountCodeByCode(code);
    if (existing) {
      return res.status(400).json({ error: "Discount code already exists" });
    }

    // Create Stripe coupon and promotion code
    let stripeCouponId: string | undefined;
    let stripePromotionCodeId: string | undefined;

    try {
      if (stripe) {
        // Create Stripe coupon
        const coupon = await stripe.coupons.create({
          percent_off: percentOff,
          duration: 'forever',
          metadata: { code: code.toUpperCase() }
        });
        stripeCouponId = coupon.id;

        // Create promotion code using new API format
        const promoParams: any = {
          promotion: {
            type: 'coupon',
            coupon: coupon.id
          },
          code: code.toUpperCase(),
          active: isActive !== false,
        };
        if (maxUses) {
          promoParams.max_redemptions = maxUses;
        }
        if (validUntil) {
          promoParams.expires_at = Math.floor(new Date(validUntil).getTime() / 1000);
        }
        const promotionCode = await stripe.promotionCodes.create(promoParams);
        stripePromotionCodeId = promotionCode.id;
      }
    } catch (stripeError) {
      console.error("[STRIPE] Failed to create coupon:", stripeError);
      // Continue without Stripe integration - code will work locally
    }

    const discountCode = await storage.createDiscountCode({
      code: code.toUpperCase(),
      percentOff,
      description: description || null,
      maxUses: maxUses || null,
      validFrom: validFrom ? new Date(validFrom) : null,
      validUntil: validUntil ? new Date(validUntil) : null,
      isActive: isActive !== false,
      stripeCouponId: stripeCouponId || null,
      stripePromotionCodeId: stripePromotionCodeId || null,
      createdBy: userId,
    });

    res.json(discountCode);
  } catch (error) {
    console.error("Create discount code error:", error);
    res.status(500).json({ error: "Failed to create discount code" });
  }
});

// Update a discount code (admin only)
router.patch("/api/admin/discount-codes/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive, maxUses, validUntil } = req.body;

    const discountCode = await storage.getDiscountCodeById(id);
    if (!discountCode) {
      return res.status(404).json({ error: "Discount code not found" });
    }

    // Update Stripe promotion code if exists
    if (discountCode.stripePromotionCodeId && isActive !== undefined) {
      try {
        if (stripe) {
          await stripe.promotionCodes.update(discountCode.stripePromotionCodeId, {
            active: isActive
          });
        }
      } catch (stripeError) {
        console.error("[STRIPE] Failed to update promotion code:", stripeError);
      }
    }

    const updated = await storage.updateDiscountCode(id, {
      isActive: isActive !== undefined ? isActive : discountCode.isActive,
      maxUses: maxUses !== undefined ? maxUses : discountCode.maxUses,
      validUntil: validUntil ? new Date(validUntil) : discountCode.validUntil,
    });

    res.json(updated);
  } catch (error) {
    console.error("Update discount code error:", error);
    res.status(500).json({ error: "Failed to update discount code" });
  }
});

// Delete a discount code (admin only)
router.delete("/api/admin/discount-codes/:id", requireAdmin, async (req, res) => {
  try {
    const discountCode = await storage.getDiscountCodeById(req.params.id);
    if (!discountCode) {
      return res.status(404).json({ error: "Discount code not found" });
    }

    // Deactivate Stripe promotion code if exists
    if (discountCode.stripePromotionCodeId) {
      try {
        if (stripe) {
          await stripe.promotionCodes.update(discountCode.stripePromotionCodeId, {
            active: false
          });
        }
      } catch (stripeError) {
        console.error("[STRIPE] Failed to deactivate promotion code:", stripeError);
      }
    }

    await storage.deleteDiscountCode(req.params.id);
    res.json({ success: true });
  } catch (error) {
    console.error("Delete discount code error:", error);
    res.status(500).json({ error: "Failed to delete discount code" });
  }
});

// Sync a discount code to Stripe (admin only)
router.post("/api/admin/discount-codes/:id/sync-stripe", requireAdmin, async (req, res) => {
  try {
    console.log(`[STRIPE SYNC] Starting sync for discount code ID: ${req.params.id}`);

    const discountCode = await storage.getDiscountCodeById(req.params.id);
    if (!discountCode) {
      console.log(`[STRIPE SYNC] Discount code not found: ${req.params.id}`);
      return res.status(404).json({ error: "Discount code not found" });
    }

    console.log(`[STRIPE SYNC] Found discount code: ${discountCode.code}, percentOff: ${discountCode.percentOff}`);

    // If already has Stripe IDs, return success
    if (discountCode.stripePromotionCodeId) {
      console.log(`[STRIPE SYNC] Already synced: ${discountCode.stripePromotionCodeId}`);
      return res.json({
        success: true,
        message: "Already synced to Stripe",
        stripePromotionCodeId: discountCode.stripePromotionCodeId
      });
    }

    if (!stripe) {
      console.log(`[STRIPE SYNC] Stripe not configured`);
      return res.status(500).json({ error: "Stripe is not configured. Please ensure STRIPE_SECRET_KEY is set." });
    }

    let stripeCouponId: string;
    let stripePromotionCodeId: string;

    // First, check if a promotion code with this name already exists in Stripe
    console.log(`[STRIPE SYNC] Checking for existing promotion code: ${discountCode.code}`);

    const existingPromoCodes = await stripe.promotionCodes.list({
      code: discountCode.code,
      limit: 1
    });

    console.log(`[STRIPE SYNC] Found ${existingPromoCodes.data.length} existing codes`);

    if (existingPromoCodes.data.length > 0) {
      // Use existing promotion code
      const existingPromo = existingPromoCodes.data[0] as any;
      stripeCouponId = typeof existingPromo.coupon === 'string' ? existingPromo.coupon : existingPromo.coupon.id;
      stripePromotionCodeId = existingPromo.id;

      console.log(`[STRIPE SYNC] Using existing promotion code ${stripePromotionCodeId}`);
    } else {
      // Create new Stripe coupon
      console.log(`[STRIPE SYNC] Creating new coupon with ${discountCode.percentOff}% off`);
      const coupon = await stripe.coupons.create({
        percent_off: discountCode.percentOff,
        duration: 'forever',
        metadata: { code: discountCode.code }
      });
      stripeCouponId = coupon.id;
      console.log(`[STRIPE SYNC] Created coupon: ${coupon.id}`);

      // Create promotion code using the new API format
      console.log(`[STRIPE SYNC] Creating promotion code: ${discountCode.code}`);
      const promoParams: any = {
        promotion: {
          type: 'coupon',
          coupon: coupon.id
        },
        code: discountCode.code,
        active: discountCode.isActive,
      };
      if (discountCode.maxUses) {
        promoParams.max_redemptions = discountCode.maxUses;
      }
      if (discountCode.validUntil) {
        promoParams.expires_at = Math.floor(new Date(discountCode.validUntil).getTime() / 1000);
      }
      const promotionCode = await stripe.promotionCodes.create(promoParams);
      stripePromotionCodeId = promotionCode.id;

      console.log(`[STRIPE SYNC] Created promotion code ${stripePromotionCodeId}`);
    }

    // Update database with Stripe IDs
    console.log(`[STRIPE SYNC] Updating database with Stripe IDs`);
    await storage.updateDiscountCode(discountCode.id, {
      stripeCouponId,
      stripePromotionCodeId
    });

    console.log(`[STRIPE SYNC] Sync complete for ${discountCode.code}`);
    res.json({
      success: true,
      message: "Synced to Stripe",
      stripeCouponId,
      stripePromotionCodeId
    });
  } catch (error: any) {
    console.error("[STRIPE SYNC] Error:", error);
    console.error("[STRIPE SYNC] Error stack:", error.stack);
    res.status(500).json({
      error: error.message || "Failed to sync discount code to Stripe",
      details: error.type || error.code || "Unknown error"
    });
  }
});

export default router;
