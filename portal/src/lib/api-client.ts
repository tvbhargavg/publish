import axios, { type AxiosError } from "axios";

export const apiClient = axios.create({
  baseURL: "",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

export interface ApiErrorPayload {
  message?: string;
  errors?: Record<string, string[]>;
}

export function extractApiError(err: unknown): {
  status: number;
  message: string;
  fieldErrors: Record<string, string>;
} {
  if (axios.isAxiosError(err)) {
    const axErr = err as AxiosError<ApiErrorPayload>;
    const status = axErr.response?.status ?? 500;
    const data = axErr.response?.data;
    const fieldErrors: Record<string, string> = {};
    if (data?.errors) {
      for (const [k, v] of Object.entries(data.errors)) {
        if (Array.isArray(v) && v.length > 0) {
          fieldErrors[k] = v[0];
        }
      }
    }
    const firstFieldMsg = Object.values(fieldErrors)[0];
    const message =
      firstFieldMsg ||
      data?.message ||
      axErr.message ||
      "Something went wrong.";
    return { status, message, fieldErrors };
  }
  if (err instanceof Error) {
    return { status: 500, message: err.message, fieldErrors: {} };
  }
  return { status: 500, message: "Something went wrong.", fieldErrors: {} };
}
