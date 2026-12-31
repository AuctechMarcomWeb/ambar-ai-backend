/**
 * Application-wide constants.
 */

export const ROLES = {
  SUPERADMIN: "SUPERADMIN",
  ADMIN: "ADMIN",
  HOD: "HOD",
  TRANSPORT_MANAGER: "TRANSPORT_MANAGER",
  DISPATCH: "DISPATCH",
  GATE: "GATE",
  LOADING: "LOADING",
  EMPLOYEE: "EMPLOYEE",
  DRIVER_TRANSPORTER: "DRIVER_TRANSPORTER",
  FLEET_CONTROLLER: "FLEET_CONTROLLER",
};

export const ROLE_LABELS = {
  SUPERADMIN: "Super Admin",
  ADMIN: "Admin",
  HOD: "HOD",
  TRANSPORT_MANAGER: "Transport Manager",
  DISPATCH: "Dispatch",
  GATE: "Gate",
  LOADING: "Loading",
  EMPLOYEE: "Employee",
  DRIVER_TRANSPORTER: "Driver/Transporter",
  FLEET_CONTROLLER: "Fleet Controller",
};

export const ALL_ROLES = Object.values(ROLES);

export const USER_STATUS = {
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
};

export const GENDER = {
  MALE: "MALE",
  FEMALE: "FEMALE",
  OTHER: "OTHER",
};

export const OTP_PURPOSE = {
  LOGIN: "LOGIN",
  RESET_PASSWORD: "RESET_PASSWORD",
};

export const ALLOWED_SORT_FIELDS = [
  "createdAt",
  "updatedAt",
  "name",
  "email",
  "phone",
  "userId",
  "lastLoginAt",
  "status",
];

export const PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,}$/;

export const FCM_TOKEN_MAX_LENGTH = 1024;
