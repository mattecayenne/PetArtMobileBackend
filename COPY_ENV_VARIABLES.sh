#!/bin/bash

# Script to extract and display environment variables from .env file
# This makes it easy to copy long values for Render.com

ENV_FILE="${1:-.env}"

if [ ! -f "$ENV_FILE" ]; then
    echo "Error: .env file not found at $ENV_FILE"
    echo "Usage: ./COPY_ENV_VARIABLES.sh [path/to/.env]"
    exit 1
fi

echo "=========================================="
echo "Environment Variables for Render.com"
echo "=========================================="
echo ""

# Function to extract variable value
extract_var() {
    local var_name=$1
    # Use grep to find the line, then sed to extract the value
    # Handles both quoted and unquoted values
    grep "^${var_name}=" "$ENV_FILE" | sed "s/^${var_name}=//" | sed 's/^"//' | sed 's/"$//' | sed "s/^'//" | sed "s/'$//"
}

# Required variables
echo "=== REQUIRED VARIABLES ==="
echo ""

echo "1. NODE_ENV"
echo "NODE_ENV=$(extract_var NODE_ENV)"
echo ""

echo "2. DATABASE_URL"
echo "DATABASE_URL=$(extract_var DATABASE_URL)"
echo ""

echo "3. FIREBASE_SERVICE_ACCOUNT_KEY"
echo "FIREBASE_SERVICE_ACCOUNT_KEY=$(extract_var FIREBASE_SERVICE_ACCOUNT_KEY)"
echo ""

echo "4. FIREBASE_PROJECT_ID"
echo "FIREBASE_PROJECT_ID=$(extract_var FIREBASE_PROJECT_ID)"
echo ""

echo "5. ADMIN_UIDS"
echo "ADMIN_UIDS=$(extract_var ADMIN_UIDS)"
echo ""

echo "6. STRIPE_SECRET_KEY"
echo "STRIPE_SECRET_KEY=$(extract_var STRIPE_SECRET_KEY)"
echo ""

echo "7. STRIPE_WEBHOOK_SECRET"
echo "STRIPE_WEBHOOK_SECRET=$(extract_var STRIPE_WEBHOOK_SECRET)"
echo ""

echo "8. EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY"
echo "EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=$(extract_var EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY)"
echo ""

echo "9. PRINTIFY_API_KEY"
echo "PRINTIFY_API_KEY=$(extract_var PRINTIFY_API_KEY)"
echo ""

echo "10. PRINTIFY_SHOP_ID"
echo "PRINTIFY_SHOP_ID=$(extract_var PRINTIFY_SHOP_ID)"
echo ""

echo "11. PRINTIFY_BASE_URL"
echo "PRINTIFY_BASE_URL=$(extract_var PRINTIFY_BASE_URL)"
echo ""

echo "12. PRINTIFY_WEBHOOK_SECRET"
echo "PRINTIFY_WEBHOOK_SECRET=$(extract_var PRINTIFY_WEBHOOK_SECRET)"
echo ""

echo "13. OPENAI_API_KEY"
echo "OPENAI_API_KEY=$(extract_var OPENAI_API_KEY)"
echo ""

echo ""

echo "15. API_BASE_URL"
echo "API_BASE_URL=$(extract_var API_BASE_URL)"
echo ""

echo "=== OPTIONAL VARIABLES ==="
echo ""

echo "16. CLOUDFLARE_ACCOUNT_ID"
echo "CLOUDFLARE_ACCOUNT_ID=$(extract_var CLOUDFLARE_ACCOUNT_ID)"
echo ""

echo "17. CLOUDFLARE_R2_ACCESS_KEY_ID"
echo "CLOUDFLARE_R2_ACCESS_KEY_ID=$(extract_var CLOUDFLARE_R2_ACCESS_KEY_ID)"
echo ""

echo "18. CLOUDFLARE_R2_SECRET_ACCESS_KEY"
echo "CLOUDFLARE_R2_SECRET_ACCESS_KEY=$(extract_var CLOUDFLARE_R2_SECRET_ACCESS_KEY)"
echo ""

echo "19. CLOUDFLARE_R2_BUCKET_NAME"
echo "CLOUDFLARE_R2_BUCKET_NAME=$(extract_var CLOUDFLARE_R2_BUCKET_NAME)"
echo ""

echo "20. APP_NAME"
echo "APP_NAME=$(extract_var APP_NAME)"
echo ""

echo "21. FRONTEND_URL"
echo "FRONTEND_URL=$(extract_var FRONTEND_URL)"
echo ""

echo "=========================================="
echo "Done! Copy each variable above to Render.com"
echo "=========================================="

