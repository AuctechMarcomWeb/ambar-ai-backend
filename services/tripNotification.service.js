import prisma from "../config/db.js";
import { createNotification, createBulkNotifications } from "./notification.service.js";

/**
 * Get users by role
 * @param {string|string[]} roles - Single role or array of roles
 * @returns {Promise<string[]>} - Array of user IDs
 */
const getUsersByRole = async (roles) => {
  const roleArray = Array.isArray(roles) ? roles : [roles];
  
  const users = await prisma.user.findMany({
    where: {
      roles: { hasSome: roleArray },
      status: "ACTIVE",
    },
    select: { id: true },
  });

  return users.map((u) => u.id);
};

/**
 * Notify when driver arrives at factory
 * Notify: GATE role users
 */
export const notifyArrivedAtFactory = async (trip, driverName) => {
  const gateUserIds = await getUsersByRole("GATE");

  if (gateUserIds.length === 0) {
    console.log("⚠️  No GATE users found for notification");
    return;
  }

  await createBulkNotifications(gateUserIds, {
    type: "ARRIVED_AT_FACTORY",
    title: "🚛 Vehicle Arrived at Factory",
    message: `Driver ${driverName} (${trip.vehicleRegNo}) has arrived at factory gate. Trip: ${trip.tripNumber}`,
    priority: "HIGH",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      driverId: trip.driverId,
    },
  });

  console.log(`✅ Notified ${gateUserIds.length} GATE users about trip ${trip.tripNumber}`);
};

/**
 * Notify when gate-in is complete
 * Notify: TRANSPORT_MANAGER role users
 */
export const notifyGateInComplete = async (trip, gateUserName) => {
  const managerIds = await getUsersByRole("TRANSPORT_MANAGER");

  if (managerIds.length === 0) {
    console.log("⚠️  No TRANSPORT_MANAGER users found for notification");
    return;
  }

  await createBulkNotifications(managerIds, {
    type: "GATE_IN_COMPLETE",
    title: "✅ Gate-In Completed",
    message: `Gate-in completed by ${gateUserName} for vehicle ${trip.vehicleRegNo}. Ready for assignment. Trip: ${trip.tripNumber}`,
    priority: "HIGH",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      companyId: trip.companyId,
      customerId: trip.customerId,
    },
  });

  console.log(`✅ Notified ${managerIds.length} TRANSPORT_MANAGER users about trip ${trip.tripNumber}`);
};

/**
 * Notify when trip is assigned
 * Notify: Assigned DISPATCH manager
 */
export const notifyTripAssigned = async (trip, managerName, dispatchUserId) => {
  await createNotification({
    userId: dispatchUserId,
    type: "TRIP_ASSIGNED",
    title: "📋 New Trip Assigned",
    message: `${managerName} assigned you trip ${trip.tripNumber} for vehicle ${trip.vehicleRegNo}. Delivery: ${trip.deliveryLocation || "TBD"}`,
    priority: "HIGH",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      deliveryLocation: trip.deliveryLocation,
      assignedBy: trip.assignedBy,
    },
  });

  console.log(`✅ Notified DISPATCH user ${dispatchUserId} about assigned trip ${trip.tripNumber}`);
};

/**
 * Notify when loading is complete
 * Notify: ACCOUNT role users
 */
export const notifyLoadingComplete = async (trip, dispatchUserName) => {
  const accountUserIds = await getUsersByRole("ACCOUNT");

  if (accountUserIds.length === 0) {
    console.log("⚠️  No ACCOUNT users found for notification");
    return;
  }

  await createBulkNotifications(accountUserIds, {
    type: "LOADING_COMPLETE",
    title: "📦 Loading Completed",
    message: `Loading completed by ${dispatchUserName} for trip ${trip.tripNumber}. Vehicle ${trip.vehicleRegNo} ready for billing.`,
    priority: "HIGH",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      actualMaterial: trip.actualMaterial,
      actualQuantity: trip.actualQuantity,
    },
  });

  console.log(`✅ Notified ${accountUserIds.length} ACCOUNT users about trip ${trip.tripNumber}`);
};

/**
 * Notify when bill is generated
 * Notify: GATE role users
 */
export const notifyBillGenerated = async (trip, accountUserName) => {
  const gateUserIds = await getUsersByRole("GATE");

  if (gateUserIds.length === 0) {
    console.log("⚠️  No GATE users found for notification");
    return;
  }

  await createBulkNotifications(gateUserIds, {
    type: "BILL_GENERATED",
    title: "📄 Bill Generated",
    // Invoice numbers are not shown to the gate: it types them from the driver's papers at exit
    message: `Invoice recorded by ${accountUserName} for trip ${trip.tripNumber}. Vehicle ${trip.vehicleRegNo} ready for gate-out – check the driver's invoice at exit.`,
    priority: "HIGH",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
    },
  });

  console.log(`✅ Notified ${gateUserIds.length} GATE users about bill for trip ${trip.tripNumber}`);
};

/**
 * Notify when gate-out is complete
 * Notify: Driver and TRANSPORT_MANAGER
 */
export const notifyGateOutComplete = async (trip, gateUserName) => {
  // Notify driver
  if (trip.driverId) await createNotification({
    userId: trip.driverId,
    type: "GATE_OUT_COMPLETE",
    title: "🚚 Gate-Out done · गेट से बाहर",
    message: `Gate-out done by ${gateUserName} for trip ${trip.tripNumber}. Start your journey to ${trip.deliveryLocation || "the customer"}. · गेट से बाहर, अब ${trip.deliveryLocation || "कस्टमर"} के लिए निकलें।`,
    priority: "HIGH",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      deliveryLocation: trip.deliveryLocation,
    },
  });

  // Notify transport managers
  const managerIds = await getUsersByRole("TRANSPORT_MANAGER");
  if (managerIds.length > 0) {
    await createBulkNotifications(managerIds, {
      type: "GATE_OUT_COMPLETE",
      title: "🚚 Gate-Out Completed",
      message: `Trip ${trip.tripNumber} gate-out completed. Vehicle ${trip.vehicleRegNo} in transit to ${trip.deliveryLocation || "customer"}.`,
      priority: "MEDIUM",
      tripId: trip.id,
      actionUrl: `/trips/${trip.id}`,
    });
  }

  console.log(`✅ Notified driver and managers about gate-out for trip ${trip.tripNumber}`);
};

/**
 * Inward: unloading is done and the vehicle only waits for gate exit.
 * Notify: GATE role users
 */
export const notifyReadyForExit = async (trip, dispatchUserName) => {
  const gateUserIds = await getUsersByRole("GATE");

  if (gateUserIds.length === 0) {
    console.log("⚠️  No GATE users found for notification");
    return;
  }

  await createBulkNotifications(gateUserIds, {
    type: "TRIP_STATUS_UPDATE",
    title: "🏁 Unloaded – ready for exit",
    message: `Inward vehicle ${trip.vehicleRegNo} unloaded by ${dispatchUserName} (trip ${trip.tripNumber}). No bill needed – complete gate-out.`,
    priority: "HIGH",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      movementCategory: "INLOADING",
    },
  });

  console.log(`✅ Notified ${gateUserIds.length} GATE users to exit inward trip ${trip.tripNumber}`);
};

/**
 * Inward gate-out: the trip is finished at the gate (no customer journey).
 * Notify: driver and TRANSPORT_MANAGER
 */
export const notifyInwardGateOut = async (trip, gateUserName) => {
  if (trip.driverId) await createNotification({
    userId: trip.driverId,
    type: "GATE_OUT_COMPLETE",
    title: "🏁 Gate-Out done – trip complete · ट्रिप पूरी",
    message: `Gate-out done by ${gateUserName} for inward trip ${trip.tripNumber}. Thank you! · आपकी ट्रिप पूरी हो गई, धन्यवाद!`,
    priority: "HIGH",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      movementCategory: "INLOADING",
    },
  });

  const managerIds = await getUsersByRole("TRANSPORT_MANAGER");
  if (managerIds.length > 0) {
    await createBulkNotifications(managerIds, {
      type: "GATE_OUT_COMPLETE",
      title: "🏁 Inward Trip Completed",
      message: `Inward trip ${trip.tripNumber} (${trip.vehicleRegNo}) gate-out completed and closed.`,
      priority: "MEDIUM",
      tripId: trip.id,
      actionUrl: `/trips/${trip.id}`,
    });
  }

  console.log(`✅ Notified driver and managers about inward gate-out ${trip.tripNumber}`);
};

/**
 * Notify when delay is acknowledged
 * Notify: TRANSPORT_MANAGER and assigned DISPATCH
 */
export const notifyDelayAcknowledged = async (trip, actorName, reason) => {
  const userIds = [];

  // Get transport managers
  const managerIds = await getUsersByRole("TRANSPORT_MANAGER");
  userIds.push(...managerIds);

  // Add assigned dispatch manager if exists
  if (trip.dispatchManagerId) {
    userIds.push(trip.dispatchManagerId);
  }

  if (userIds.length === 0) {
    console.log("⚠️  No users found for delay notification");
    return;
  }

  // Remove duplicates
  const uniqueUserIds = [...new Set(userIds)];

  await createBulkNotifications(uniqueUserIds, {
    type: "DELAY_ACKNOWLEDGEMENT",
    title: "⚠️ Trip Delay Reported",
    message: `${DELAY_ROLE[trip.status] || "Team"} ${actorName || ""} recorded a delay for trip ${trip.tripNumber} (${trip.vehicleRegNo}). Reason: ${reason}`.replace(/\s+/g, " "),
    priority: "URGENT",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      delayReason: reason,
    },
  });

  console.log(`✅ Notified ${uniqueUserIds.length} users about delay in trip ${trip.tripNumber}`);
};

/**
 * Notify when expense is added
 * Notify: TRANSPORT_MANAGER
 */
export const notifyExpenseAdded = async (trip, driverName, expense) => {
  const managerIds = await getUsersByRole("TRANSPORT_MANAGER");

  if (managerIds.length === 0) {
    console.log("⚠️  No TRANSPORT_MANAGER users found for notification");
    return;
  }

  await createBulkNotifications(managerIds, {
    type: "EXPENSE_ADDED",
    title: "💰 Trip Expense Added",
    message: `Driver ${driverName} added ${expense.categoryName ? `${expense.categoryName} ` : ""}expense of ₹${expense.amount} for trip ${trip.tripNumber}. Reason: ${expense.description}`,
    priority: "MEDIUM",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}/expenses`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      amount: expense.amount,
      description: expense.description,
    },
  });

  console.log(`✅ Notified ${managerIds.length} TRANSPORT_MANAGER users about expense for trip ${trip.tripNumber}`);
};

/**
 * Notify when trip is completed
 * Notify: TRANSPORT_MANAGER and ACCOUNT
 */
export const notifyTripCompleted = async (trip, driverName) => {
  const userIds = [];

  // One query; a user holding both roles is returned once
  userIds.push(...(await getUsersByRole(["TRANSPORT_MANAGER", "ACCOUNT"])));

  if (userIds.length === 0) {
    console.log("⚠️  No users found for trip completion notification");
    return;
  }

  await createBulkNotifications(userIds, {
    type: "TRIP_STATUS_UPDATE",
    title: "✅ Trip Completed",
    message: `Trip ${trip.tripNumber} completed by driver ${driverName}. Vehicle ${trip.vehicleRegNo} returned to factory.`,
    priority: "MEDIUM",
    tripId: trip.id,
    actionUrl: `/trips/${trip.id}`,
    metadata: {
      tripNumber: trip.tripNumber,
      vehicleRegNo: trip.vehicleRegNo,
      completedAt: new Date().toISOString(),
    },
  });

  console.log(`✅ Notified ${userIds.length} users about trip completion ${trip.tripNumber}`);
};

// "2h 10m" / "45m"
const fmtMins = (m) => {
  if (!Number.isFinite(m)) return "";
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h}h ${r}m` : `${r}m`;
};

/**
 * Driver tapped "Returned to Factory" (trip closed).
 * Notify: GATE (vehicle is at the gate), plus Transport Managers.
 * With `nextTrip` the same tap started the next trip, so the Gate gets one
 * alert: returned from TRP-x, waiting for Gate-In on TRP-y.
 * Never throws — a failed push must not fail the trip action.
 */
export const notifyReturnedToFactory = async (trip, driverName, { nextTrip = null, timings = null } = {}) => {
  try {
    const gateIds = await getUsersByRole("GATE");
    const ret = fmtMins(timings?.returnTotalMins);
    const retText = ret ? ` Return time ${ret} (since unloading).` : "";
    const who = driverName ? ` (${driverName})` : "";

    if (gateIds.length) {
      await createBulkNotifications(gateIds, nextTrip
        ? {
            type: "ARRIVED_AT_FACTORY",
            title: "🏠 Vehicle returned · Gate-In needed",
            message: `${trip.vehicleRegNo}${who} is back from trip ${trip.tripNumber}.${retText} Do Gate-In for next trip ${nextTrip.tripNumber}.`,
            priority: "HIGH",
            tripId: nextTrip.id,
            actionUrl: `/trips/${nextTrip.id}`,
            metadata: {
              tripNumber: nextTrip.tripNumber,
              vehicleRegNo: trip.vehicleRegNo,
              driverId: trip.driverId,
              previousTripNumber: trip.tripNumber,
              returnTotalMins: timings?.returnTotalMins ?? null,
              event: "RETURNED_TO_FACTORY",
            },
          }
        : {
            type: "TRIP_STATUS_UPDATE",
            title: "🏠 Vehicle returned to factory",
            message: `${trip.vehicleRegNo}${who} is back at the factory. Trip ${trip.tripNumber} closed.${retText}`,
            priority: "HIGH",
            tripId: trip.id,
            actionUrl: `/trips/${trip.id}`,
            metadata: {
              tripNumber: trip.tripNumber,
              vehicleRegNo: trip.vehicleRegNo,
              driverId: trip.driverId,
              returnTotalMins: timings?.returnTotalMins ?? null,
              event: "RETURNED_TO_FACTORY",
            },
          });
    }
    console.log(`✅ Return of ${trip.tripNumber}: notified ${gateIds.length} GATE users`);
  } catch (error) {
    console.error("Returned-to-factory notification failed:", error?.message);
  }
};

/**
 * Keep the driver informed at every step done by Gate / Transport Manager /
 * Dispatch Manager / Accounts (English · Hindi, so every driver can read it).
 * Never throws — a failed push must not fail the trip action.
 * @param {object} trip   populated trip (needs driverId, tripNumber, vehicleRegNo)
 * @param {"GATE_IN"|"TRIP_ASSIGNED"|"LOADING_STARTED"|"DETAILS_UPDATED"|"LOADING_COMPLETE"|"BILL_GENERATED"|"REACHED_CUSTOMER"|"UNLOADING_DONE"|"RETURN_STARTED"|"TRIP_COMPLETE"} event
 * @param {string} actorName  who did it
 */
export const notifyDriverUpdate = async (trip, event, actorName = "", extra = {}) => {
  try {
    if (!trip?.driverId) return;
    const by = actorName ? ` by ${actorName}` : "";
    const qty = trip.quantity != null ? `${trip.quantity} ${trip.unit || ""}`.trim() : "";
    const material = [trip.materialDescription, qty].filter(Boolean).join(" · ");

    const MESSAGES = {
      GATE_IN: {
        type: "GATE_IN_COMPLETE",
        title: "✅ Gate-In done · गेट-इन हो गया",
        message: `Gate-in done${by} for ${trip.vehicleRegNo}. Transport Manager will assign your trip. · गेट-इन हो गया, ट्रांसपोर्ट मैनेजर ट्रिप असाइन करेंगे।`,
      },
      TRIP_ASSIGNED: {
        type: "TRIP_ASSIGNED",
        title: "📋 Trip assigned · ट्रिप असाइन हुई",
        message: `Transport Manager${by} assigned your trip ${trip.tripNumber}.${material ? ` Material: ${material}.` : ""}${trip.deliveryLocation ? ` Delivery: ${trip.deliveryLocation}.` : ""} · ट्रिप असाइन हो गई, लोडिंग जल्द शुरू होगी।`,
      },
      LOADING_STARTED: {
        type: "TRIP_STATUS_UPDATE",
        title: "🏗️ Loading started · लोडिंग शुरू",
        message: `Dispatch Manager${by} started loading ${trip.vehicleRegNo}. · माल लोड होना शुरू हो गया।`,
      },
      DETAILS_UPDATED: {
        type: "TRIP_STATUS_UPDATE",
        title: "✏️ Trip details updated · ट्रिप बदली गई",
        message: `Dispatch Manager${by} updated your trip ${trip.tripNumber}.${material ? ` Now: ${material}.` : ""} · माल की जानकारी बदली गई है।`,
      },
      LOADING_COMPLETE: {
        type: "LOADING_COMPLETE",
        title: "📦 Loading complete · माल लोड हो गया",
        message: `Loading complete${by}${trip.actualMaterial ? `: ${trip.actualMaterial} · ${trip.actualQuantity ?? ""} ${trip.unit || ""}`.trimEnd() : ""}. Waiting for bill. · माल लोड हो गया, बिल का इंतज़ार करें।`,
      },
      BILL_GENERATED: {
        type: "BILL_GENERATED",
        title: "📄 Bill ready · बिल तैयार",
        message: `Bill ${trip.billNumber || ""} ready${by}. Go to the gate for exit. · बिल तैयार है, गेट पर जाकर बाहर निकलें।`,
      },
      // Transport Manager / Dispatch / Accounts recorded a delay reason
      DELAY_NOTED: {
        type: "DELAY_ACKNOWLEDGEMENT",
        title: "⏳ Delay update · देरी की जानकारी",
        message: `${extra.role || "Team"}${by} noted a delay${extra.reason ? `: "${extra.reason}"` : ""}. Please wait. · ${extra.roleHi || "टीम"} ने देरी बताई${extra.reason ? `: "${extra.reason}"` : ""} – कृपया इंतज़ार करें।`,
      },
      REACHED_CUSTOMER: {
        type: "TRIP_STATUS_UPDATE",
        title: "📍 Reached customer · कस्टमर के पास",
        message: `Arrival at customer recorded for ${trip.tripNumber}. Next: unload and add the unloading photo. · अगला: माल उतारकर फोटो लगाएँ।`,
      },
      UNLOADING_DONE: {
        type: "TRIP_STATUS_UPDATE",
        title: "📦 Unloading done · माल उतारा",
        message: `Unloading recorded for ${trip.tripNumber}. Tap "Start Return to Factory". · अब 'वापसी शुरू करें' दबाएँ।`,
      },
      RETURN_STARTED: {
        type: "TRIP_STATUS_UPDATE",
        title: "🏠 Return to factory started · वापसी शुरू",
        message: `Return journey started for ${trip.tripNumber}. Tap "Arrived at Factory" when you reach the gate. · फैक्ट्री पहुँचकर 'Arrived at Factory' दबाएँ।`,
      },
      TRIP_COMPLETE: {
        type: "TRIP_STATUS_UPDATE",
        title: "🏁 Trip complete · ट्रिप पूरी",
        message: `Trip ${trip.tripNumber} is complete. Thank you! · ट्रिप पूरी हुई, धन्यवाद!`,
      },
      // Inward: unloaded at the factory, gate exit is next
      READY_FOR_EXIT: {
        type: "TRIP_STATUS_UPDATE",
        title: "🏁 Unloading done · माल उतर गया",
        message: `Unloading complete for ${trip.tripNumber}. Take the vehicle to the gate for exit. · गाड़ी गेट पर ले जाएँ, बाहर निकलने के लिए।`,
      },
    };

    const msg = MESSAGES[event];
    if (!msg) return;

    await createNotification({
      userId: trip.driverId,
      ...msg,
      priority: "HIGH",
      tripId: trip.id,
      actionUrl: `/trips/${trip.id}`,
      metadata: {
        tripNumber: trip.tripNumber,
        vehicleRegNo: trip.vehicleRegNo,
        event,
        forRole: "DRIVER",
      },
    });
    console.log(`✅ Notified driver ${trip.driverId} (${event}) for trip ${trip.tripNumber}`);
  } catch (error) {
    console.error(`Driver notification (${event}) failed:`, error?.message);
  }
};

/**
 * Driver progress after Gate-Out (reached customer / unloading done)
 * Notify: TRANSPORT_MANAGER users + this trip's Dispatch Manager. Never throws.
 * @param {"REACHED_CUSTOMER"|"UNLOADING_DONE"|"RETURN_STARTED"} event
 */
export const notifyDriverProgress = async (trip, event, driverName = "") => {
  try {
    const driver = driverName || "Driver";
    const MESSAGES = {
      REACHED_CUSTOMER: {
        title: "📍 Reached Customer",
        message: `${driver} (${trip.vehicleRegNo}) reached ${trip.deliveryLocation || "the customer"}. Trip: ${trip.tripNumber}`,
      },
      UNLOADING_DONE: {
        title: "📦 Unloading Completed",
        message: `${driver} (${trip.vehicleRegNo}) finished unloading. Trip: ${trip.tripNumber}`,
      },
      RETURN_STARTED: {
        title: "🏠 Return Started",
        message: `${driver} (${trip.vehicleRegNo}) started the return journey to the factory. Trip: ${trip.tripNumber}`,
      },
    };
    const msg = MESSAGES[event];
    if (!msg) return;

    const userIds = [...(await getUsersByRole("TRANSPORT_MANAGER"))];
    if (trip.dispatchManagerId) userIds.push(trip.dispatchManagerId);
    if (!userIds.length) return;

    await createBulkNotifications(userIds, {
      type: "TRIP_STATUS_UPDATE",
      ...msg,
      priority: "MEDIUM",
      tripId: trip.id,
      actionUrl: `/trips/${trip.id}`,
      metadata: {
        tripNumber: trip.tripNumber,
        vehicleRegNo: trip.vehicleRegNo,
        event,
      },
    });
    console.log(`✅ Notified ${new Set(userIds).size} managers (${event}) for trip ${trip.tripNumber}`);
  } catch (error) {
    console.error(`Driver progress notification (${event}) failed:`, error?.message);
  }
};

// Which team records a delay at each status (acknowledge-delay endpoint)
const DELAY_ROLE = {
  GATE_IN_COMPLETE: "Transport Manager",
  TRIP_ASSIGNED: "Dispatch Manager",
  LOADING_COMPLETE: "Accounts",
};

/**
 * Keep Transport Managers informed of factory steps they don't do themselves.
 * Never throws.
 * @param {"LOADING_STARTED"|"DETAILS_UPDATED"|"LOADING_COMPLETE"|"BILL_GENERATED"} event
 */
export const notifyTransportManagers = async (trip, event, actorName = "") => {
  try {
    const by = actorName ? ` by ${actorName}` : "";
    const qty = trip.quantity != null ? `${trip.quantity} ${trip.unit || ""}`.trim() : "";
    const MESSAGES = {
      LOADING_STARTED: {
        type: "TRIP_STATUS_UPDATE",
        title: "🏗️ Loading Started",
        message: `Loading started${by} for ${trip.vehicleRegNo}. Trip: ${trip.tripNumber}`,
      },
      // Start Loading tapped by mistake – back to waiting
      LOADING_START_REVERTED: {
        type: "TRIP_STATUS_UPDATE",
        title: "↩️ Loading Start Reverted",
        message: `${trip.movementCategory === "INLOADING" ? "Unloading" : "Loading"} start reverted${by} for ${trip.vehicleRegNo}. Trip ${trip.tripNumber} is waiting again.${trip._reason ? ` Reason: ${trip._reason}` : ""}`,
      },
      DETAILS_UPDATED: {
        type: "TRIP_STATUS_UPDATE",
        title: "✏️ Trip Details Updated",
        message: `Dispatch Manager${by} updated trip ${trip.tripNumber}: ${[trip.materialDescription, qty].filter(Boolean).join(" · ") || "details changed"}.`,
      },
      LOADING_COMPLETE: {
        type: "LOADING_COMPLETE",
        title: "📦 Loading Completed",
        message: `Loading completed${by} for ${trip.vehicleRegNo}. Trip ${trip.tripNumber} sent to Accounts.`,
      },
      BILL_GENERATED: {
        type: "BILL_GENERATED",
        title: "📄 Bill Generated",
        message: `Bill ${trip.billNumber || ""} generated${by} for ${trip.vehicleRegNo}. Trip ${trip.tripNumber} ready for gate-out.`.replace(/\s+/g, " "),
      },
      // Inward: Accounts recorded the supplier invoice (vehicle flow unchanged)
      INWARD_INVOICE: {
        type: "BILL_GENERATED",
        title: "📄 Inward Invoice Recorded",
        message: `Invoice ${trip.billNumber || ""} recorded${by} for inward trip ${trip.tripNumber} (${trip.vehicleRegNo}).`.replace(/\s+/g, " "),
      },
      // Inward: unloaded at the factory, waiting for gate exit (no bill)
      UNLOADING_COMPLETE: {
        type: "TRIP_STATUS_UPDATE",
        title: "🏁 Inward Unloading Completed",
        message: `Inward vehicle ${trip.vehicleRegNo} unloaded${by}. Trip ${trip.tripNumber} ready for gate-out (no bill).`,
      },
    };
    const msg = MESSAGES[event];
    if (!msg) return;
    const managerIds = await getUsersByRole("TRANSPORT_MANAGER");
    if (!managerIds.length) {
      console.log(`⚠️  No TRANSPORT_MANAGER users for ${event} (trip ${trip.tripNumber})`);
      return;
    }
    await createBulkNotifications(managerIds, {
      ...msg,
      priority: "MEDIUM",
      tripId: trip.id,
      actionUrl: `/trips/${trip.id}`,
      metadata: { tripNumber: trip.tripNumber, vehicleRegNo: trip.vehicleRegNo, event },
    });
    console.log(`✅ Notified ${managerIds.length} TRANSPORT_MANAGER users (${event}) for trip ${trip.tripNumber}`);
  } catch (error) {
    console.error(`Transport Manager notification (${event}) failed:`, error?.message);
  }
};

/**
 * Admin / Superadmin / Director: main trip milestones only (not every small edit).
 * The user who did the action is left out. Never throws.
 * @param {string} event  key of MESSAGES below
 * @param {{ actorName?: string, actorId?: string, reason?: string }} [opts]
 */
export const notifyLeadership = async (trip, event, { actorName = "", actorId = "", reason = "" } = {}) => {
  try {
    const by = actorName ? ` by ${actorName}` : "";
    const v = trip.vehicleRegNo || "";
    const t = trip.tripNumber || "";
    const MESSAGES = {
      ARRIVED_AT_FACTORY: ["🚛 Vehicle at Factory Gate", `${v} arrived at the factory gate. Trip ${t}.`, "ARRIVED_AT_FACTORY"],
      GATE_IN:            ["✅ Gate-In Done", `Gate-in${by} for ${v}. Trip ${t} waiting for assignment.`, "GATE_IN_COMPLETE"],
      TRIP_ASSIGNED:      ["📋 Trip Assigned", `Trip ${t} (${v}) assigned${by} to ${trip.dispatchManager?.name || "Dispatch"}. Delivery: ${trip.deliveryLocation || "—"}.`, "TRIP_ASSIGNED"],
      LOADING_COMPLETE:   ["📦 Loading Completed", `Loading completed${by} for ${v}. Trip ${t} sent to Accounts.`, "LOADING_COMPLETE"],
      BILL_GENERATED:     ["📄 Bill Generated", `Bill ${trip.billNumber || ""} generated${by} for ${v}. Trip ${t} ready for gate-out.`, "BILL_GENERATED"],
      GATE_OUT:           ["🚚 Gate-Out Done", `${v} left the factory${by}. Trip ${t} on the way to ${trip.deliveryLocation || "the customer"}.`, "GATE_OUT_COMPLETE"],
      REACHED_CUSTOMER:   ["📍 Reached Customer", `${v} reached ${trip.deliveryLocation || "the customer"}. Trip ${t}.`, "TRIP_STATUS_UPDATE"],
      UNLOADING_DONE:     ["📦 Unloading Completed", `${v} finished unloading. Trip ${t}.`, "TRIP_STATUS_UPDATE"],
      UNLOADING_COMPLETE: ["🏁 Inward Unloading Completed", `${v} unloaded at the factory${by}. Trip ${t} ready for gate exit.`, "TRIP_STATUS_UPDATE"],
      RETURN_STARTED:     ["🏠 Return Started", `${v} started the return journey to the factory. Trip ${t}.`, "TRIP_STATUS_UPDATE"],
      TRIP_COMPLETE:      ["🏁 Trip Completed", `Trip ${t} (${v}) completed and returned to factory.`, "TRIP_STATUS_UPDATE"],
      DELAY:              ["⚠️ Trip Delay", `${DELAY_ROLE[trip.status] || "Team"}${by} recorded a delay on trip ${t} (${v}). Reason: ${reason || "—"}`, "DELAY_ACKNOWLEDGEMENT"],
    };
    const m = MESSAGES[event];
    if (!m) return;
    const [title, message, type] = m;

    const ids = (await getUsersByRole(["ADMIN", "SUPERADMIN", "DIRECTOR"])).filter(
      (id) => id !== actorId,
    );
    if (!ids.length) return;

    await createBulkNotifications(ids, {
      type,
      title,
      message: message.replace(/\s+/g, " "),
      priority: event === "DELAY" ? "HIGH" : "LOW",
      tripId: trip.id,
      actionUrl: `/trips/${trip.id}`,
      metadata: { tripNumber: t, vehicleRegNo: v, event, forRole: "LEADERSHIP" },
    });
    console.log(`✅ Notified ${ids.length} admin/director users (${event}) for trip ${t}`);
  } catch (error) {
    console.error(`Admin/Director notification (${event}) failed:`, error?.message);
  }
};

/**
 * A step was edited or cancelled (trip corrections). Tells the next role, the
 * Transport Managers and the driver; a cancel also goes to Admin / Director.
 * The user who made the change is left out. Never throws.
 * @param {"GATE_IN"|"ASSIGN"|"LOADING"|"BILL"|"GATE_OUT"} step
 * @param {"EDIT"|"UNDO"} kind
 */
export const notifyTripCorrection = async (trip, step, kind, opts = {}) => {
  const { actorName = "", actorId = "", reason = "", previousDispatchManagerId = "", tripCancelled = false } = opts;
  try {
    const STEP_TEXT = {
      GATE_IN:  ["Gate-In", "गेट-इन", "Gate"],
      ASSIGN:   ["Trip assignment", "ट्रिप असाइनमेंट", "Transport Manager"],
      LOADING:  ["Loading", "लोडिंग", "Dispatch Manager"],
      BILL:     ["Bill", "बिल", "Accounts"],
      GATE_OUT: ["Gate-Out", "गेट-आउट", "Gate"],
    };
    const [label, labelHi, role] = STEP_TEXT[step] || [step, step, "Team"];
    const by = actorName ? ` by ${actorName}` : "";
    const why = reason ? ` Reason: ${reason}` : "";
    const edited = kind === "EDIT";

    // Who has to know: the next role in the flow (+ TM), per step
    const ids = new Set();
    const addRole = async (r) => (await getUsersByRole(r)).forEach((id) => ids.add(id));
    if (step === "GATE_IN") await addRole("TRANSPORT_MANAGER");
    if (step === "ASSIGN") {
      [trip.dispatchManagerId, previousDispatchManagerId].filter(Boolean).forEach((id) => ids.add(id));
    }
    if (step === "LOADING") await addRole(["ACCOUNT", "TRANSPORT_MANAGER"]);
    if (step === "BILL") await addRole(["GATE", "TRANSPORT_MANAGER"]);
    if (step === "GATE_OUT") await addRole("TRANSPORT_MANAGER");
    if (!edited) await addRole(["ADMIN", "SUPERADMIN", "DIRECTOR"]);
    ids.delete(trip.driverId); // driver gets its own (bilingual) message below
    ids.delete(actorId);

    const title = tripCancelled
      ? "❌ Gate Entry Cancelled"
      : edited
      ? `✏️ ${label} Updated`
      : `↩️ ${label} Cancelled`;
    const message = tripCancelled
      ? `${role}${by} cancelled the gate entry of ${trip.vehicleRegNo}. Trip ${trip.tripNumber} closed.${why}`
      : edited
      ? `${role}${by} updated ${label.toLowerCase()} of trip ${trip.tripNumber} (${trip.vehicleRegNo}).${why}`
      : `${role}${by} cancelled ${label.toLowerCase()} of trip ${trip.tripNumber} (${trip.vehicleRegNo}). Trip moved back to ${String(trip.status).replace(/_/g, " ").toLowerCase()}.${why}`;

    const common = {
      type: "TRIP_STATUS_UPDATE",
      priority: edited ? "MEDIUM" : "HIGH",
      tripId: trip.id,
      actionUrl: `/trips/${trip.id}`,
      metadata: { tripNumber: trip.tripNumber, vehicleRegNo: trip.vehicleRegNo, step, kind, reason },
    };

    if (ids.size) {
      await createBulkNotifications([...ids], { ...common, title, message });
    }

    // Driver
    if (trip.driverId && trip.driverId !== actorId) {
      await createNotification({
        ...common,
        userId: trip.driverId,
        title: tripCancelled
          ? "❌ Gate entry cancelled · गेट एंट्री रद्द"
          : edited
          ? `✏️ ${label} updated · ${labelHi} बदला गया`
          : `↩️ ${label} cancelled · ${labelHi} रद्द`,
        message: tripCancelled
          ? `Gate entry of ${trip.vehicleRegNo} was cancelled${by}.${why} · गेट एंट्री रद्द हुई।`
          : edited
          ? `${role}${by} updated your trip ${trip.tripNumber}.${why} · आपकी ट्रिप की जानकारी बदली गई।`
          : `${role}${by} cancelled the ${label.toLowerCase()} step of your trip ${trip.tripNumber}.${why} · यह स्टेप रद्द हुआ, कृपया इंतज़ार करें।`,
        metadata: { ...common.metadata, forRole: "DRIVER" },
      });
    }
    console.log(`✅ Correction ${kind} ${step} on trip ${trip.tripNumber}: notified ${ids.size} users + driver`);
  } catch (error) {
    console.error(`Correction notification (${kind} ${step}) failed:`, error?.message);
  }
};

export default {
  notifyArrivedAtFactory,
  notifyReturnedToFactory,
  notifyGateInComplete,
  notifyTripAssigned,
  notifyLoadingComplete,
  notifyBillGenerated,
  notifyGateOutComplete,
  notifyDelayAcknowledged,
  notifyExpenseAdded,
  notifyTripCompleted,
  notifyDriverUpdate,
  notifyDriverProgress,
  notifyTransportManagers,
  notifyLeadership,
  notifyTripCorrection,
};
