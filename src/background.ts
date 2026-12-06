// Background price checks. Android runs this roughly every few hours,
// whenever the phone allows it (battery saver can delay it).
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import * as Notifications from "expo-notifications";
import { checkAll } from "./checker";
import { reportError } from "./crash";

export const TASK_NAME = "tellme-price-check";
export const CHANNEL_ID = "price-alerts";

// Must be defined at module load, before the app renders.
try {
  TaskManager.defineTask(TASK_NAME, async () => {
    try {
      await checkAll();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
} catch (e) {
  reportError(e, "Setting up background checks");
}

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (e) {
  reportError(e, "Setting up notifications");
}

export async function setupNotifications(): Promise<boolean> {
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: "Price alerts",
    importance: Notifications.AndroidImportance.HIGH,
  });
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

export async function scheduleBackgroundChecks(intervalHours: number): Promise<boolean> {
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
  if (await TaskManager.isTaskRegisteredAsync(TASK_NAME)) await BackgroundTask.unregisterTaskAsync(TASK_NAME);
  await BackgroundTask.registerTaskAsync(TASK_NAME, { minimumInterval: intervalHours * 60 });
  return true;
}
