# Using Gearman

[README](../README.md) · [Open Gearman](https://bragsdale.net/tools/gearman/) · [Account help](OPERATIONS.md#account-administration)

## Sign in and add a passkey

Use an account created by the server operator or open a private invitation from a project owner. If you received a temporary password, enter it as **Current password**, choose a different password of 12–200 characters and select **Update password**. Keep the recovery password in a password manager.

Open **Account & passkeys** from the project menu. Give the device a recognizable name, choose **Add passkey** and finish the device prompt. Test **Sign in with a passkey** after signing out. You can register multiple devices. Remove lost devices from this same screen. A password change signs out other sessions and leaves existing passkeys registered.

## Plan a job

1. Open the project menu on a phone or use the desktop sidebar. Choose **New project**, enter the project name, machine or category and goal, then **Create project**. Use the sidebar to switch projects. Sample projects can be deleted through **Project settings**.
2. Choose **Add task**. Under **Plan**, enter a title, priority, due date and **Assigned to**. Use **Add task** for a new work order or **Save work** to commit changes to an existing one. Closing the editor discards its draft.
3. Under **Subtasks**, paste one step per line. Enter adds the batch, Shift+Enter adds a line. Each task holds up to 75 steps, including hidden completed ones. Use the grip or arrows to reorder steps. Expand a step for notes and a target date. **Hide completed** keeps the remaining work visible.
4. Open **Photos** to add pictures or **Notes** to write a comment and choose **Add note**. Wait for image processing, then save the work order. Wait for **Saved to server** before switching devices.
5. Open **Calendar** to find task and subtask deadlines. Select an entry to edit the work order. **History** shows up to 300 recent activity entries per project.

**Example dependency.** Create “Order seat covers” and “Install seat covers”. Open “Install seat covers” and check “Order seat covers” under **Plan → Dependencies**. The installation appears under **Blocked** until every selected prerequisite is done. Gearman hides choices that would form a loop. **Ready** lists unfinished jobs with no open prerequisites.

The blocked indicator guides scheduling. You can still mark a blocked job complete manually. Checking off every subtask leaves the parent status unchanged. Completing the parent also leaves unfinished steps open. Overall progress counts completed work orders.

**Repeat jobs.** Select **Save template** to copy the current draft into your personal library. This saves the template separately from the task. In **Templates**, select **Add to project** on a starter or saved template. The new job keeps the instructions, priority, checklist notes and parts details. It starts with unchecked steps, parts marked **Need to buy** and no dates, assignees, dependencies, photos or comments. The library keeps your latest 50 saved templates.

## Parts and costs

- Open **Parts → Add part** or **Add first part**. Enter the name, part number, supplier, purchase link, fitment notes, quantity, unit and **unit cost**. Choose an **Assigned work order** or leave it under **General project**. Select **Add to list**. Parts entered in a task's **Parts** tab appear here after saving the task.
- The list opens on **Need to buy**. Change a row to **Ordered** when you place the order and **On hand** when it arrives. A row leaves the current filter when its status changes. Use **All parts** to find it again. Search by name, number, supplier, details or task.
- Costs are in USD. Four plugs at $6.50 each count as one row and $26.00 toward the total. The summary covers the whole project even when search narrows the list. For a partial delivery, split quantities into separate rows with their own statuses.
- Choose the part name or pencil to move it to another task. Moving a part preserves its cost and status. Deleting a task returns its parts to **General project** and removes its dependency links. Removing a part deletes the line item.

## Working with a crew

1. Wait for **Saved to server**, then select **Crew → Create crew link → Copy**. Send the link privately. Creating the first link moves that project to shared storage immediately. Other projects and personal templates remain private.
2. Each link works once and expires in seven days. Create one per person. Anyone with a valid link can join as an editor. A project can have 25 active links.
3. Existing users choose **Sign in first**, then **Join shared project**. New users choose **Create account and join**. Select the project in the sidebar if another one is active.
4. Owners and editors can edit tasks, parts and project details. Only the owner can create links, remove members or delete the shared project for everyone. Editors can leave. Leaving or removal clears that member's assignments and ends their server access. Previously downloaded copies remain on their devices.

Refresh from the server after another person finishes editing. Updates appear on load or refresh. Avoid editing the same private workspace in multiple tabs because the latest private save wins.

## Save problems and exports

| What you see | What to do |
| --- | --- |
| **Not saved** | Keep the tab open. Export a copy, reconnect, then make another edit to trigger a save. Check the photo limits below if it fails again. |
| **Newer copy found** or access changed | Copy any open draft text and choose **Export backup** before **Reload latest**. Reload replaces the entire workspace. Review the latest version and reapply any missing changes manually. Ask the owner if the project is gone. |
| Missing or expired invitation | Request a fresh private link. Opening a preview leaves the link available until someone joins. |
| Passkey prompt expired | Retry from one tab or use your recovery password. Contact the operator if you lose both methods. |

Each task accepts up to 12 photos, with a 15 MiB input limit per image. The browser reduces the longest edge to at most 1,600 pixels and stores a JPEG copy. Keep original images separately. The **25 MiB save limit covers the entire request**, including every visible project and its embedded images. If the save is too large, keep a copy and reduce or remove photos.

**Export backup** saves the workspace currently in memory, including shared data and personal templates. It excludes open form drafts, login credentials and database records for restoring accounts. Store the JSON privately. For a full restore, contact the operator and see [SQLite recovery](OPERATIONS.md#sqlite-backups-and-recovery).
