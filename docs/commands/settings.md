# /settings
Configure global bot settings for this guild.

By default, this command requires the **Manage Events** permission. This can be changed in the integrations settings of the server.

## Subcommands
### Display
> [!usage] `/settings display`

Show all the current settings in a panel, and edit them from there.

### Server language
> [!usage] `/settings language [language]`
> - **`language`** — English ; Français

### Default timezone
> [!usage]
> `/settings timezone [timezone]`
> - **`timezone`** — IANA time zone names (e.g., `America/New_York`, `Asia/Tokyo`).

### Upcoming events count
Number of future events we always want visible.
It controls the buffer size : Higher values mean more events created in advance.
> [!usage]
> `/settings buffer_size [value]`
> - **`[value]`** — Frequency of the future events the bot keeps created ahead of time (1–100).

Increase this for high-frequency schedules.

### Auto-rename channels
Enables automatic renaming of channels configured via `/variables channel rename`.
> [!usage]
> `/settings autorename_channel [?switch]`
> - **`switch`** : Boolean to enable/disable

### Logs
Sends a message in a channel each time the configuration changes, with who made the change and when:
- creation and edition of a cycle (its settings, its blocs and its banners);
- pause, resumption and deletion of a cycle;
- changes of the variables and of the channel templates;
- changes of the bot settings.
> [!usage]
> `/settings logs [?channel]`
> - **`channel`** — Text channel of the logs. Without channel, the logs are disabled.

The bot needs the **View Channel**, **Send Messages**, **Attach Files** and **Read Message History** permissions in this channel.

> [!IMPORTANT]
> The banners are attached to the log messages of the cycles. Discord makes the images sent in the wizard expire after 24 hours: these messages are the copy the bot uses to create the next events. **Don't delete them**: the bot then forgets these copies, and the banners will be lost once there is no event left to take them from. Deleting the channel of the logs also disables them. The bot never saves the images on its server.

---

> [!TIP]
> - Language affects bot responses and command descriptions where Discord supports it.
> - `autorename_channel` must be enabled for `/variables channel rename` to take effect.

> [!example]
>
> ```bash
> /settings language:English
> /settings timezone:Europe/Paris
> /settings future_min_blocks:3
> /settings autorename_channel:true
> /settings logs channel:#chronolette-logs
> ```

> [!IMPORTANT]
> Channel auto-rename templates use `§` delimiters.
> See [`/variables channel`](variables.md#channel) for configuration.

To configure template-specific settings (date format, weather city, counter start, etc.), see [Using Templates and Placeholders](using-templates-and-placeholders.md).