# Register the uploads

For maintainers of this mod. Players and authors of other mods need none of this.

A player can put the files of a report into their own Google Drive, Dropbox or GitHub. Each of them allows that only to a registered app. Registration is free and needs no payment card. A build without the number of an app has no upload to that storage, and nothing else changes.

| Storage | Takes | Sees |
|---|---|---|
| Google Drive | The zip file | Only files that the mod made |
| Dropbox | The zip file | Only the folder `Apps/Tell the Modder` |
| GitHub | The texts of the zip file, as a secret gist | All gists. The mod only adds one |

## Google Drive

1. Open the [Google Cloud console](https://console.cloud.google.com/projectcreate) and create a project with the name of this mod.
2. [Enable the Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) in it.
3. Open the [Google Auth Platform](https://console.cloud.google.com/auth/overview) and fill in the app name and the support address. Choose "External" as the audience. Players see the support address, so do not use a private one.
4. Under "Data access" add the scope `.../auth/drive.file`. It covers only files that the app makes itself. Add no other scope.
5. Under "Clients" create a client of the type "Desktop app". Keep its client ID and client secret.
6. Test the upload while the app is in the state "Testing". Only accounts from the list of test users can sign in then.
7. Under "Branding" add the home page and the privacy policy. Google allows the next step only then.
8. Under "Audience" press "Publish app".

## Dropbox

1. [Create an app](https://www.dropbox.com/developers/apps/create) with "Scoped access" and "App folder".
2. Under "Permissions" switch on `files.content.write` and `sharing.write`.
3. Under "Settings" add the redirect addresses `http://127.0.0.1:47811`, `http://127.0.0.1:47812` and `http://127.0.0.1:47813`. The mod takes the first free one. Allow public clients. Keep the app key. The secret is not used.
4. Under "Settings" enable more users, otherwise only your own account can sign in. Up to 500 players can use the app then. When 50 have used it, Dropbox gives two weeks to apply for production. While few people use the app, Dropbox first asks each player whether they trust its developer.

## GitHub

1. [Create an OAuth app](https://github.com/settings/applications/new) with the name of this mod. The callback address is not used, enter the address of the repository.
2. Switch on "Enable Device Flow" and leave "Expire user access tokens" on. Keep the client ID. No secret is needed.

## Build with them

```powershell
dotnet build Source -c Release -p:GoogleClientId=... -p:GoogleClientSecret=... -p:DropboxClientId=... -p:GitHubClientId=...
```

A Google client of the type "Desktop app" cannot keep its secret, because every player has the file. The numbers stay out of the repository so that copies of this mod do not use our registration by accident.

## What happens in the game

1. The game opens the page of the storage in the browser. Google and Dropbox return the answer to a port on the player's computer. On GitHub the player enters a code that is already copied.
2. The mod uploads the files and allows everyone with the link to open them.
3. The link goes into the text for GitHub or Steam.

The permission stays in memory until the game closes. It is never written to the disk, where other mods could read it. The player can delete the files in the storage at any time.
