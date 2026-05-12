#!/bin/sh
set -e

# Wait for database
echo "Waiting for database..."
# Use netcat (nc) to check if db host port 5432 is open
until nc -z db 5432; do
  echo "Database is unavailable - sleeping"
  sleep 1
done
echo "Database is up - executing migrations"

# Run migrations/sync schema
# Using db push for development to ensure schema is in sync without manual migration creation
npx prisma db push

# Run seed
echo "Seeding database..."
npx prisma db seed

# Start application
node dist/index.js
