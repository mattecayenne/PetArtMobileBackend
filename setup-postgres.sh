#!/bin/bash

# Setup script for PostgreSQL database
# Run with: sudo bash setup-postgres.sh

echo "🚀 Setting up PostgreSQL for Pet Art App..."

# Start PostgreSQL service
echo "📦 Starting PostgreSQL service..."
systemctl start postgresql
systemctl enable postgresql

# Create database and user
echo "🗄️  Creating database and user..."
sudo -u postgres psql << EOF
-- Create database if it doesn't exist
SELECT 'CREATE DATABASE petart_db' 
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'petart_db')\gexec

-- Grant privileges
GRANT ALL PRIVILEGES ON DATABASE petart_db TO postgres;
ALTER DATABASE petart_db OWNER TO postgres;

-- Show databases
\l

-- Quit
\q
EOF

echo "✅ PostgreSQL setup complete!"
echo ""
echo "Set DATABASE_URL for your local PostgreSQL role."
echo ""
echo "Next steps:"
echo "1. Run: cd ."
echo "2. Run: npx prisma migrate dev --name init"
echo "3. Run: npm run dev"

