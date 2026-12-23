# Customer Distance Field Added

## Overview
Added a `distance` field to the Customer model positioned before the `billingAddress` field.

## Changes Made

### 1. Database Schema (`backend/prisma/models/customer.prisma`)
```prisma
model Customer {
  // ... other fields ...
  gstNumber       String?
  panNumber       String?
  distance        String?        // NEW: Distance field (in km or other unit)
  billingAddress  String?
  // ... rest of fields ...
}
```

### 2. Database Migration
- **Migration**: `20261222120000_add_customer_distance`
- **SQL**: `ALTER TABLE "Customer" ADD COLUMN "distance" TEXT;`
- **Status**: ✅ Applied successfully

### 3. Validator Updated (`backend/validators/customer.validator.js`)
Both `createCustomerSchema` and `updateCustomerSchema` now include:
```javascript
distance: z.string().trim().max(50).optional().nullable()
```

### 4. Prisma Client Regenerated
- Generated Prisma Client now includes the `distance` field
- TypeScript types automatically updated

## Usage

### Create Customer with Distance
```bash
curl -X POST http://localhost:9004/api/v1/customers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "partyName": "ABC Company",
    "mobileNumber": "9876543210",
    "distance": "15 km",
    "billingAddress": "123 Main St"
  }'
```

### Update Customer Distance
```bash
curl -X PATCH http://localhost:9004/api/v1/customers/{customerId} \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "distance": "20 km"
  }'
```

## Field Details
- **Field Name**: `distance`
- **Type**: String (optional, nullable)
- **Max Length**: 50 characters
- **Position**: After `panNumber`, before `billingAddress`
- **Purpose**: Store customer distance information (e.g., "15 km", "20 kilometers", "10 miles")

## Database Status
```bash
# Check migration status
npx prisma migrate status

# View Customer table structure
npx prisma studio  # Opens GUI to view data
```

## Next Steps (Frontend)
To add distance input in the admin frontend:
1. Update `ambar-ai-admin/src/components/CustomerModal.jsx`
2. Add distance input field between PAN Number and Billing Address
3. Include distance in form state and submission

## Completed
✅ Prisma schema updated  
✅ Database migration created and applied  
✅ Validator schemas updated (create & update)  
✅ Prisma Client regenerated  
✅ Ready for API usage
