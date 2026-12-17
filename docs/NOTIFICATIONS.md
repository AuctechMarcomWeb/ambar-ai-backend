# Notification System Documentation

## Overview

The notification system provides **in-app notifications** and **Firebase Cloud Messaging (FCM) push notifications** to keep users informed about trip status changes and system events.

---

## Architecture

### Components

1. **Notification Model** (`prisma/models/notification.prisma`)
   - Stores all in-app notifications
   - Tracks read/unread status
   - Records FCM push delivery status

2. **FCM Service** (`services/fcm.service.js`)
   - Initializes Firebase Admin SDK
   - Sends push notifications to single/multiple users
   - Manages FCM token updates and cleanup

3. **Notification Service** (`services/notification.service.js`)
   - Creates in-app notifications
   - Triggers FCM push notifications
   - Provides notification CRUD operations

4. **Trip Notification Service** (`services/tripNotification.service.js`)
   - Trip workflow-specific notification handlers
   - Role-based notification routing
   - Contextual message generation

5. **Notification Controller** (`controllers/notification.controller.js`)
   - REST API endpoints for notifications
   - FCM token management

6. **Notification Routes** (`routes/notification.routes.js`)
   - API route definitions

---

## Trip Workflow Notifications

### Notification Flow

| Event | Triggered By | Notified Role(s) | Notification Type |
|-------|--------------|------------------|-------------------|
| **Driver arrives at factory** | Driver (DRIVER_TRANSPORTER) | GATE | `ARRIVED_AT_FACTORY` |
| **Gate-in complete** | Gate user (GATE) | TRANSPORT_MANAGER | `GATE_IN_COMPLETE` |
| **Trip assigned** | Transport Manager (TRANSPORT_MANAGER) | Assigned DISPATCH user | `TRIP_ASSIGNED` |
| **Loading complete** | Dispatch (DISPATCH) | ACCOUNT | `LOADING_COMPLETE` |
| **Bill generated** | Account (ACCOUNT) | GATE | `BILL_GENERATED` |
| **Gate-out complete** | Gate (GATE) | Driver + TRANSPORT_MANAGER | `GATE_OUT_COMPLETE` |
| **Delay acknowledged** | Any authorized user | TRANSPORT_MANAGER + DISPATCH | `DELAY_ACKNOWLEDGEMENT` |
| **Expense added** | Driver (DRIVER_TRANSPORTER) | TRANSPORT_MANAGER | `EXPENSE_ADDED` |
| **Trip completed** | Driver (DRIVER_TRANSPORTER) | TRANSPORT_MANAGER + ACCOUNT | `TRIP_STATUS_UPDATE` |

### Example: Driver Arrives at Factory

**Trigger:** Driver hits `/api/v1/trips/arrived-at-factory`

```javascript
// In trip.controller.js
await notifyArrivedAtFactory(trip, driverName);
```

**Result:**
- All active users with `GATE` role receive:
  - In-app notification in database
  - FCM push notification to their mobile device
  - Notification includes trip number, vehicle reg no, and deep link

---

## API Endpoints

### Base URL: `/api/v1/notifications`

All endpoints require authentication via JWT token.

#### 1. Get Notifications
```http
GET /api/v1/notifications
Query Parameters:
  - page (number, default: 1)
  - limit (number, default: 20)
  - unreadOnly (boolean, default: false)
```

**Response:**
```json
{
  "success": true,
  "message": "Notifications retrieved",
  "data": {
    "notifications": [
      {
        "id": "uuid",
        "type": "TRIP_ASSIGNED",
        "title": "New Trip Assigned",
        "message": "Manager assigned you trip TRP-0042...",
        "priority": "HIGH",
        "tripId": "uuid",
        "isRead": false,
        "readAt": null,
        "actionUrl": "/trips/uuid",
        "createdAt": "2026-12-17T10:30:00Z"
      }
    ],
    "total": 45,
    "unreadCount": 12,
    "page": 1,
    "totalPages": 3
  }
}
```

#### 2. Get Unread Count
```http
GET /api/v1/notifications/unread-count
```

**Response:**
```json
{
  "success": true,
  "data": { "count": 12 }
}
```

#### 3. Mark as Read
```http
PATCH /api/v1/notifications/:id/read
```

#### 4. Mark All as Read
```http
PATCH /api/v1/notifications/mark-all-read
```

**Response:**
```json
{
  "success": true,
  "message": "12 notifications marked as read",
  "data": { "count": 12 }
}
```

#### 5. Delete Notification
```http
DELETE /api/v1/notifications/:id
```

#### 6. Update FCM Token
```http
POST /api/v1/notifications/fcm-token
Content-Type: application/json

{
  "fcmToken": "dXfG4h2K..."
}
```

---

## Firebase Setup

### 1. Create Firebase Project
1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Create new project: "Amber AI"
3. Add Android/iOS app
4. Enable Cloud Messaging

### 2. Generate Service Account Key
1. Project Settings → Service Accounts
2. Click "Generate new private key"
3. Download JSON file

### 3. Configure Backend
Add to `.env`:
```bash
FIREBASE_SERVICE_ACCOUNT='{"type":"service_account","project_id":"amber-ai",...}'
```

**Important:** Paste the entire JSON as a single-line string.

### 4. Mobile App Integration

#### Android (React Native)
```bash
npm install @react-native-firebase/app @react-native-firebase/messaging
```

#### iOS (React Native)
```bash
cd ios && pod install
```

#### Request FCM Token
```javascript
import messaging from '@react-native-firebase/messaging';

// Request permission
await messaging().requestPermission();

// Get FCM token
const token = await messaging().getToken();

// Send to backend
await axios.post('/api/v1/notifications/fcm-token', { fcmToken: token });
```

#### Listen for Notifications
```javascript
// Foreground messages
messaging().onMessage(async remoteMessage => {
  console.log('Notification:', remoteMessage);
  // Show in-app notification
});

// Background/quit state
messaging().setBackgroundMessageHandler(async remoteMessage => {
  console.log('Background notification:', remoteMessage);
});
```

---

## Testing

### 1. Test without Firebase (Development)
If `FIREBASE_SERVICE_ACCOUNT` is not configured:
- In-app notifications work normally
- FCM push notifications are skipped (logged as warning)
- No errors thrown

### 2. Test with Postman

#### Simulate Driver Arrival
```http
POST http://localhost:9004/api/v1/trips/arrived-at-factory
Authorization: Bearer <driver-jwt-token>
Content-Type: application/json

{
  "vehicleId": "uuid",
  "arrivedAtFactoryPhoto": "https://cloudinary.com/...",
  "note": "Arrived at gate 2"
}
```

**Expected:**
- Trip created with status `ARRIVED_AT_FACTORY`
- All `GATE` users receive notification
- FCM push sent to their devices

#### Check Notifications
```http
GET http://localhost:9004/api/v1/notifications
Authorization: Bearer <gate-user-jwt-token>
```

### 3. Manual FCM Test
Use Firebase Console → Cloud Messaging → Send test message.

---

## Database Schema

```prisma
enum NotificationType {
  TRIP_STATUS_UPDATE
  TRIP_ASSIGNED
  GATE_IN_COMPLETE
  LOADING_COMPLETE
  BILL_GENERATED
  GATE_OUT_COMPLETE
  ARRIVED_AT_FACTORY
  DELAY_ACKNOWLEDGEMENT
  EXPENSE_ADDED
  SYSTEM_ALERT
}

enum NotificationPriority {
  LOW
  MEDIUM
  HIGH
  URGENT
}

model Notification {
  id       String               @id @default(uuid())
  userId   String
  type     NotificationType
  title    String
  message  String
  priority NotificationPriority @default(MEDIUM)
  
  tripId String?
  
  isRead     Boolean   @default(false)
  readAt     DateTime?
  isPushSent Boolean   @default(false)
  pushSentAt DateTime?
  pushError  String?
  
  actionUrl String?
  metadata  String?
  
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([userId])
  @@index([type])
  @@index([isRead])
  @@index([createdAt])
}
```

---

## Frontend Integration Example

### React Hook for Notifications
```javascript
import { useState, useEffect } from 'react';
import axios from 'axios';

export const useNotifications = () => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = async () => {
    try {
      const { data } = await axios.get('/api/v1/notifications');
      setNotifications(data.data.notifications);
      setUnreadCount(data.data.unreadCount);
    } catch (error) {
      console.error('Failed to fetch notifications:', error);
    } finally {
      setLoading(false);
    }
  };

  const markAsRead = async (id) => {
    try {
      await axios.patch(`/api/v1/notifications/${id}/read`);
      fetchNotifications();
    } catch (error) {
      console.error('Failed to mark as read:', error);
    }
  };

  const markAllAsRead = async () => {
    try {
      await axios.patch('/api/v1/notifications/mark-all-read');
      fetchNotifications();
    } catch (error) {
      console.error('Failed to mark all as read:', error);
    }
  };

  useEffect(() => {
    fetchNotifications();
    // Poll every 30 seconds
    const interval = setInterval(fetchNotifications, 30000);
    return () => clearInterval(interval);
  }, []);

  return {
    notifications,
    unreadCount,
    loading,
    markAsRead,
    markAllAsRead,
    refresh: fetchNotifications,
  };
};
```

### Notification Bell Icon
```jsx
import { BellOutlined } from '@ant-design/icons';
import { Badge } from 'antd';
import { useNotifications } from './hooks/useNotifications';

function NotificationBell() {
  const { unreadCount } = useNotifications();

  return (
    <Badge count={unreadCount} offset={[-5, 5]}>
      <BellOutlined style={{ fontSize: 20, cursor: 'pointer' }} />
    </Badge>
  );
}
```

---

## Security Considerations

1. **FCM Token Storage**
   - Tokens stored in `User.fcmToken` field
   - Automatically cleared if Firebase reports invalid token

2. **Authorization**
   - All notification endpoints require authentication
   - Users can only access their own notifications

3. **Data Privacy**
   - Sensitive trip data not included in push notification payload
   - Use `data` field for IDs, not full objects

4. **Rate Limiting**
   - Consider implementing rate limits on FCM token updates
   - Prevent abuse of notification creation

---

## Troubleshooting

### Push Notifications Not Received

1. **Check Firebase Configuration**
   ```bash
   # Verify FIREBASE_SERVICE_ACCOUNT in .env
   echo $FIREBASE_SERVICE_ACCOUNT | jq .
   ```

2. **Check User FCM Token**
   ```sql
   SELECT "fcmToken" FROM "User" WHERE id = 'user-uuid';
   ```

3. **Check Backend Logs**
   - Look for FCM initialization message: `✅ Firebase Admin SDK initialized`
   - Check for send errors: `❌ FCM send error:`

4. **Verify Mobile App**
   - Ensure app has notification permissions
   - Check if FCM token is being sent to backend
   - Test with Firebase Console test message

### Notifications Not Created

1. **Check Database**
   ```sql
   SELECT * FROM "Notification" WHERE "userId" = 'user-uuid' ORDER BY "createdAt" DESC LIMIT 5;
   ```

2. **Check Role-Based Routing**
   - Verify user has correct role in `User.roles` array
   - Check if role query in `tripNotification.service.js` is correct

3. **Enable Debug Logging**
   ```javascript
   // In services/tripNotification.service.js
   console.log(`Found ${userIds.length} users with role ${role}`);
   ```

---

## Future Enhancements

1. **WebSocket Integration**
   - Real-time notification delivery
   - Eliminate polling

2. **Email Notifications**
   - Send email for high-priority notifications
   - Daily digest of unread notifications

3. **SMS Notifications**
   - Critical alerts via SMS
   - Integration with Twilio/AWS SNS

4. **Notification Preferences**
   - User-configurable notification settings
   - Mute specific notification types

5. **Rich Notifications**
   - Action buttons in push notifications
   - Images/attachments

6. **Analytics**
   - Track notification delivery rate
   - Monitor read/unread ratios
   - User engagement metrics

---

## Support

For issues or questions:
1. Check backend logs: `npm run dev`
2. Check database: `npx prisma studio`
3. Test with Postman collection: `postman/Amber AI.postman_collection.json`

---

**Last Updated:** December 17, 2026  
**Version:** 1.0.0
