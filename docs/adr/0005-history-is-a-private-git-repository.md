# The history is a private git repository

The app keeps earlier Versions of the drawings without being asked. It does that with git, run in the container, against a repository of its own per drawings folder: the repository's data is in `.excalidraw-app/history.git` and its work tree is the drawings folder. Git already stores many similar files compactly, follows a file across renames (`log --follow`) and reads any old version cheaply, and the spike (#20) found it quick enough on a mounted macOS folder. A store of copies made by the app would have to reinvent all three.

## Consequences

- The image carries git (about 130 MB more).
- No repository of the user's is read or changed. Every git command gets its configuration on the command line and ignores the user's and the system's (no hooks, no signing, `safe.directory=*`, a fixed author). The repository's exclude file leaves out everything but drawings, and the app's hidden folder gets a `.gitignore` of `*`, so a repository of the user's around the drawings folder ignores it.
- All git commands for a folder run one at a time, so a leftover `index.lock` can only be from a crash, and is removed before keeping a version.
- A version is kept when edits have been quiet for about two minutes, at least every ten minutes while they go on, just before and just after a rename, move, trash or restore, before a folder switch and when the app stops. The stop handler keeps the version before the server closes, inside the 3 s it allows.
- Git's own automatic housekeeping is off (`gc.auto=0`): the app runs `git gc` itself every hundred versions, in the folder's queue, so a save never waits for it. It measures the repository after each version, and above about half a gigabyte offers to tidy it (expire the reflog, `gc --prune=now`), which keeps every version that History shows.
- A git failure never stops saving. It shows as a notice in the app.
- Git never runs inside the store's queue, so a save never waits for it. A rename, move, trash or restore waits at most 5 s for the version before it and 5 s for the one after, and a folder switch 5 s for the one before; when git is slower, they go on and the version is kept later, in the folder's queue.
- Pre-edit copies stay in the Trash as before; they are not Versions.
