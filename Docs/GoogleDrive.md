# Register the upload to Google Drive

For maintainers of this mod. Players and authors of other mods need none of this.

A player can put the files of a report into their own Google Drive. Google allows that only to a registered app. Registration is free and needs no payment card.

## Register the app

1. Open the [Google Cloud console](https://console.cloud.google.com/projectcreate) and create a project with the name of this mod.
2. [Enable the Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) in it.
3. Open the [Google Auth Platform](https://console.cloud.google.com/auth/overview) and fill in the app name and the support address. Choose "External" as the audience. Players see the support address, so do not use a private one.
4. Under "Data access" add the scope `.../auth/drive.file`. It covers only files that the app makes itself. Add no other scope.
5. Under "Clients" create a client of the type "Desktop app". Keep its client ID and client secret.
6. Test the upload while the app is in the state "Testing". Only accounts from the list of test users can sign in then.
7. Under "Branding" add the home page and the privacy policy. Google allows the next step only then.
8. Under "Audience" press "Publish app".

## Build with it

```powershell
dotnet build Source -c Release -p:GoogleClientId=... -p:GoogleClientSecret=...
```

Without the two values the mod has no upload to Google Drive, and nothing else changes. A client of the type "Desktop app" cannot keep its secret, because every player has the file. They stay out of the repository so that copies of this mod do not use our registration by accident.

## What happens in the game

1. The game opens the page of Google in the browser. Google returns the answer to a port on the player's computer.
2. The mod makes the folder of this mod in the Drive, uploads the zip file and allows everyone with the link to open it.
3. The link goes into the text for GitHub or Steam.

The permission stays in memory until the game closes. It is never written to the disk, where other mods could read it. The player can delete the file in Google Drive at any time.
