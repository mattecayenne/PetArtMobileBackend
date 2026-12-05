import express from 'express';
import axios from 'axios';
import { verifyFirebaseToken } from '../lib/firebaseAdmin';
import { User } from '../models';

const router = express.Router();

// Apple App Store receipt validation URLs
const PRODUCTION_URL = 'https://buy.itunes.apple.com/verifyReceipt';
const SANDBOX_URL = 'https://sandbox.itunes.apple.com/verifyReceipt';

/**
 * Validate App Store receipt
 * First tries production, then falls back to sandbox if needed
 */
async function validateReceipt(receiptData: string, isProduction: boolean = true): Promise<any> {
  const url = isProduction ? PRODUCTION_URL : SANDBOX_URL;
  
  // Get shared secret from environment (for subscriptions)
  // Note: This should be set in App Store Connect under your app's App-Specific Shared Secret
  const sharedSecret = process.env.APP_STORE_SHARED_SECRET;
  
  const requestBody: any = {
    'receipt-data': receiptData,
    'exclude-old-transactions': true, // Only return latest transaction for each product
  };
  
  if (sharedSecret) {
    requestBody.password = sharedSecret;
  }
  
  try {
    const response = await axios.post(url, requestBody, {
      headers: {
        'Content-Type': 'application/json',
      },
      timeout: 10000, // 10 second timeout
    });
    
    return response.data;
  } catch (error: any) {
    console.error(`❌ Receipt validation error (${isProduction ? 'production' : 'sandbox'}):`, error.message);
    throw error;
  }
}

/**
 * POST /api/appstore/validate-receipt
 * Validate an App Store receipt and update user subscription
 */
router.post('/validate-receipt', verifyFirebaseToken, async (req: any, res) => {
  try {
    const { receiptData, transactionId } = req.body;
    const userId = req.user?.uid;
    
    if (!receiptData) {
      return res.status(400).json({ 
        success: false, 
        error: 'Receipt data is required' 
      });
    }
    
    if (!userId) {
      return res.status(401).json({ 
        success: false, 
        error: 'User authentication required' 
      });
    }
    
    console.log(`📱 Validating receipt for user: ${userId}, transactionId: ${transactionId}`);
    
    // Try production first
    let validationResult: any;
    let isSandbox = false;
    
    try {
      validationResult = await validateReceipt(receiptData, true);
      
      // Check if we got a sandbox receipt error
      if (validationResult.status === 21007) {
        console.log('📱 Receipt is from sandbox, retrying with sandbox URL...');
        validationResult = await validateReceipt(receiptData, false);
        isSandbox = true;
      }
    } catch (error: any) {
      console.error('❌ Receipt validation failed:', error.message);
      return res.status(500).json({ 
        success: false, 
        error: 'Failed to validate receipt with Apple' 
      });
    }
    
    // Check validation status
    if (validationResult.status !== 0) {
      const statusMessages: Record<number, string> = {
        21000: 'The App Store could not read the receipt data',
        21002: 'The receipt data is malformed',
        21003: 'The receipt could not be authenticated',
        21004: 'The shared secret does not match',
        21005: 'The receipt server is temporarily unavailable',
        21006: 'This receipt is valid but the subscription has expired',
        21007: 'This receipt is from the sandbox environment',
        21008: 'This receipt is from the production environment',
        21010: 'This receipt could not be authorized',
      };
      
      const errorMessage = statusMessages[validationResult.status] || `Unknown error: ${validationResult.status}`;
      console.error(`❌ Receipt validation failed with status ${validationResult.status}: ${errorMessage}`);
      
      return res.status(400).json({ 
        success: false, 
        error: errorMessage,
        status: validationResult.status 
      });
    }
    
    // Extract subscription information
    const receipt = validationResult.receipt;
    const latestReceiptInfo = validationResult.latest_receipt_info || receipt.in_app || [];
    
    if (!latestReceiptInfo || latestReceiptInfo.length === 0) {
      return res.status(400).json({ 
        success: false, 
        error: 'No purchase information found in receipt' 
      });
    }
    
    // Get the latest transaction (should be sorted by purchase_date_ms)
    const transactions = latestReceiptInfo.sort((a: any, b: any) => {
      const dateA = parseInt(a.purchase_date_ms || '0');
      const dateB = parseInt(b.purchase_date_ms || '0');
      return dateB - dateA;
    });
    
    const latestTransaction = transactions[0];
    
    if (!latestTransaction) {
      return res.status(400).json({ 
        success: false, 
        error: 'No transaction found in receipt' 
      });
    }
    
    // Map product ID to internal plan
    const productIdMapping: Record<string, { planId: string; planType: string }> = {
      'com.petstyle.com.pro.monthly': { planId: 'monthly', planType: 'monthly' },
      'com.petstyle.com.pro.yearly': { planId: 'yearly', planType: 'yearly' },
      'com.petstyle.com.platinum.monthly': { planId: 'platinum-monthly', planType: 'platinum-monthly' },
      'com.petstyle.com.platinum.yearly': { planId: 'platinum-yearly', planType: 'platinum-yearly' },
    };
    
    const productId = latestTransaction.product_id;
    const planMapping = productIdMapping[productId];
    
    if (!planMapping) {
      return res.status(400).json({ 
        success: false, 
        error: `Unknown product ID: ${productId}` 
      });
    }
    
    // Calculate expiry date
    let expiryDate: Date;
    const expiresDateMs = latestTransaction.expires_date_ms;
    
    if (expiresDateMs) {
      expiryDate = new Date(parseInt(expiresDateMs));
    } else {
      // If no expiry date, calculate based on product type
      expiryDate = new Date();
      if (productId.includes('yearly')) {
        expiryDate.setFullYear(expiryDate.getFullYear() + 1);
      } else {
        expiryDate.setMonth(expiryDate.getMonth() + 1);
      }
    }
    
    // Find user and update subscription
    const user = await User.findOne({ firebaseUid: userId });
    
    if (!user) {
      return res.status(404).json({ 
        success: false, 
        error: 'User not found' 
      });
    }
    
    // Update user subscription
    user.subscription = {
      planId: planMapping.planId,
      planType: planMapping.planType,
      isSubscribed: true,
      subscriptionExpiry: expiryDate,
      subscriptionSource: 'appstore',
      appStoreTransactionId: latestTransaction.transaction_id || transactionId || undefined,
      dailyGenerations: 0, // Reset daily generations for subscription activation
      platinumMonthlyResetDate: planMapping.planId.includes('platinum') ? new Date() : undefined,
    };
    
    await user.save();
    
    console.log(`✅ Subscription validated and updated for user ${userId}: ${planMapping.planId}, expires: ${expiryDate.toISOString()}`);
    
    return res.json({
      success: true,
      subscription: {
        planId: planMapping.planId,
        planType: planMapping.planType,
        isSubscribed: true,
        subscriptionExpiry: expiryDate.toISOString(),
        transactionId: latestTransaction.transaction_id || transactionId,
      },
      isSandbox,
    });
  } catch (error: any) {
    console.error('❌ Error validating receipt:', error);
    return res.status(500).json({ 
      success: false, 
      error: error.message || 'Failed to validate receipt' 
    });
  }
});

export default router;

