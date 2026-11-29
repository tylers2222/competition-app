# The invite link page

A static site for the invite link, `https://{name}.vercel.app/join/{code}`
(SPEC section 6). Not deployed yet: Engineering picks the name.

It does two jobs.

1. **Apple's association file.** `/.well-known/apple-app-site-association`
   is what makes `/join/{code}` a universal link, so an iPhone with the app
   installed opens the app rather than this page (W-3).
2. **The page**, for a phone without the app (W-1). It shows the code from
   the address and a link to get the app.

It shows no crew name and no people (W-2). It cannot: it would have to ask
the server who the code belongs to, and the page does not know who opened
it. The code in the address is the only thing it has.

## Before deploying

Two placeholders must be filled in, and neither is a secret.

| Where | Placeholder | What it becomes |
| --- | --- | --- |
| `.well-known/apple-app-site-association` | `REPLACE_WITH_APPLE_TEAM_ID` | The Apple Developer team ID, so the `appID` reads `TEAMID.com.competeonanything.app` |
| `join.html` | `https://testflight.apple.com/join/REPLACE_ME` | The TestFlight invitation for the first release |

The bundle identifier in the association file must match `ios.bundleIdentifier`
in `app.json`, and the host must match `ios.associatedDomains` there. All
three change together or universal links stop working.

## Deploying

Set this directory as the Vercel project's root. `vercel.json` rewrites
`/join/:code` to `join.html` and serves the association file as
`application/json`, which Apple requires.

Afterwards, check the file is served over HTTPS with no redirect:

```sh
curl -sSI https://{name}.vercel.app/.well-known/apple-app-site-association
```

A redirect, a 404 or an HTML content type all mean the link opens this page
instead of the app.

## Two things to know

- iOS downloads the association file when the app is installed or updated
  from the App Store, and does not re-read it often after that. Changing
  `paths` means deleting and reinstalling the app to see the change.
- Universal links cannot be tested in Expo Go, because the native app has to
  carry the domain. Use a development build on a real device.
- When the app moves to a domain of its own, this host must keep working:
  the vercel.app links are already in the group chat (SPEC section 6).
