;; This Source Code Form is subject to the terms of the Mozilla Public
;; License, v. 2.0. If a copy of the MPL was not distributed with this
;; file, You can obtain one at http://mozilla.org/MPL/2.0/.

(ns alvea.penpot.server
  "Penpot's server, for one person and in the browser (decision 0022).

  Penpot's editor asks everything of an HTTP API. This answers the part of
  it that editing a design needs, from memory: the service worker (sw.js)
  carries the requests here and keeps the result on the device. What a
  design is and how a change applies is Penpot's own code (app.common)."
  (:require
   [app.common.exceptions :as ex]
   [app.common.features :as cfeat]
   [app.common.files.changes :as cpc]
   [app.common.files.migrations :as fmg]
   [app.common.time :as ct]
   [app.common.transit :as t]
   [app.common.types.file :as ctf]
   [app.common.types.objects-map]
   [app.common.types.path]
   [app.common.types.shape]
   [app.common.types.tokens-lib]
   [app.common.uuid :as uuid]
   [app.common.files.builder :as fb]
   [clojure.set :as set]
   [lib.export :as export]))

(def ^:private team-id #uuid "a1fea000-0000-4000-8000-000000000001")
(def ^:private project-id #uuid "a1fea000-0000-4000-8000-000000000002")
(def ^:private profile-id #uuid "a1fea000-0000-4000-8000-000000000003")

(def ^:private permissions
  {:type :membership :is-owner true :is-admin true :can-edit true :is-logged true :can-read true})

(def ^:private features
  (set/difference cfeat/default-features cfeat/frontend-only-features))

;; {design-id {:file {...} :media {id {...}} :thumbnails {object-id media-id}
;;             :snapshots [{...}] :threads {id {...}}}}
(defonce ^:private designs (atom {}))

;; Who edits and what the design is called: Alvéa says so, each time it opens one.
(defonce ^:private person (atom {:name "Moi" :lang "fr" :theme "default"}))

(defn- design!
  [id]
  (or (get @designs id)
      (ex/raise :type :not-found :code :object-not-found :hint "design not open")))

(defn- response
  "What leaves for the editor: never the media bytes, always the permissions."
  [file]
  (assoc file :permissions permissions :project-id project-id :team-id team-id
         :has-media-trimmed false :comment-thread-seqn 0))

(defn- team
  []
  {:id team-id :name "Alvéa" :is-default true :permissions permissions
   :features (into features cfeat/frontend-only-features)
   :created-at (ct/now) :modified-at (ct/now)})

(defn- project
  []
  {:id project-id :name "Alvéa" :team-id team-id :is-default true :is-pinned false
   :permissions permissions :created-at (ct/now) :modified-at (ct/now)})

(defn- profile
  []
  (let [{:keys [name lang theme props]} @person]
    {:id profile-id :fullname name :email "alvea@example.invalid" :lang lang :theme theme
     :is-active true :is-blocked false :is-demo false :is-muted false
     :default-team-id team-id :default-project-id project-id
     :created-at (ct/now) :modified-at (ct/now)
     ;; Said to be seen already: tours and release notes have no place here.
     :props (merge {:onboarding-viewed true :onboarding-questions-answered true
                    :onboarding-team-id team-id :newsletter-updates false :newsletter-news false
                    :release-notes-viewed "2.20" :v2-info-shown true :viewed-tutorial? true
                    :viewed-walkthrough? true :workspace-visited true}
                   props)}))

(defn- summary
  [{:keys [file]}]
  (-> (select-keys file [:id :name :revn :vern :is-shared :created-at :modified-at])
      (assoc :project-id project-id :team-id team-id)))

(defn- thumbnail-uri
  [media-id]
  (str media-id))

;; --- Methods

(defmulti ^:private method (fn [name _] name))

(defmethod method :default
  [name _]
  (ex/raise :type :validation :code :method-not-available
            :hint (str "not available in Alvéa: " name)))

(defmethod method "get-profile" [_ _] (profile))
(defmethod method "get-teams" [_ _] [(team)])
(defmethod method "get-team" [_ _] (team))
(defmethod method "get-project" [_ _] (project))
(defmethod method "get-projects" [_ _] [(project)])
(defmethod method "get-all-projects" [_ _] [(project)])
(defmethod method "get-team-members" [_ _]
  [(merge (select-keys (profile) [:id :fullname :email :is-active :created-at :modified-at])
          {:name (:name @person) :is-owner true :is-admin true :can-edit true})])
(defmethod method "get-profiles-for-file-comments" [_ _]
  [(select-keys (profile) [:id :fullname :email])])
(defmethod method "get-project-files" [_ _] (mapv summary (vals @designs)))
(defmethod method "get-font-variants" [_ _] [])
(defmethod method "get-access-tokens" [_ _] [])
(defmethod method "get-webhooks" [_ _] [])
(defmethod method "get-builtin-templates" [_ _] [])
(defmethod method "get-team-shared-files" [_ _] [])
(defmethod method "get-team-recent-files" [_ _] [])
(defmethod method "get-team-invitations" [_ _] [])
(defmethod method "get-file-libraries" [_ _] [])
(defmethod method "has-file-libraries" [_ _] false)
(defmethod method "get-library-usage" [_ _] {:used-in 0})
(defmethod method "get-unread-comment-threads" [_ _] [])
(defmethod method "get-environment-data" [_ _] {:flags #{}})
(defmethod method "push-audit-events" [_ _] nil)
(defmethod method "mark-all-threads-as-read" [_ _] nil)

(defmethod method "update-profile" [_ {:keys [fullname lang theme]}]
  (swap! person merge (cond-> {} fullname (assoc :name fullname) lang (assoc :lang lang) theme (assoc :theme theme)))
  (profile))
(defmethod method "update-profile-props" [_ {:keys [props]}]
  (swap! person update :props merge props)
  (:props (profile)))

(defmethod method "get-file" [_ {:keys [id]}]
  (response (:file (design! id))))

(defmethod method "get-file-summary" [_ _]
  {:components {:count 0 :sample []} :variants {:count 0 :sample []}
   :colors {:count 0 :sample []} :typographies {:count 0 :sample []}})

(defmethod method "rename-file" [_ {:keys [id name]}]
  (design! id)
  (swap! designs update-in [id :file] assoc :name name :modified-at (ct/now))
  (summary (design! id)))

(defmethod method "get-view-only-bundle" [_ {:keys [file-id]}]
  {:file (response (:file (design! file-id)))
   :users (method "get-team-members" nil)
   :project (project)
   :share-links []
   :libraries []
   :team (team)
   :permissions (assoc permissions :in-team true)})

(defmethod method "update-file" [_ {:keys [id revn vern changes changes-with-metadata session-id features]}]
  (let [{:keys [file]} (design! id)
        changes (if changes-with-metadata (into [] (mapcat :changes) changes-with-metadata) (vec changes))]
    (when (not= vern (:vern file))
      (ex/raise :type :validation :code :vern-conflict
                :hint "A different version has been restored for the file."))
    (when (> revn (:revn file))
      (ex/raise :type :validation :code :revn-conflict
                :hint "The incoming revision number is greater that stored version."))
    (let [features (set/union (:features file) (set/difference (or features #{}) cfeat/frontend-only-features cfeat/backend-only-features))
          data (binding [cfeat/*current* features
                         cfeat/*previous* (:features file)]
                 (cpc/process-changes (:data file) changes))]
      (swap! designs update-in [id :file]
             (fn [file] (-> file
                            (assoc :data data :features features :modified-at (ct/now))
                            (update :revn inc))))
      {:revn (:revn file)
       :lagged [{:id (uuid/next) :file-id id :session-id session-id :revn (inc (:revn file)) :changes changes}]})))

;; --- Thumbnails

(defmethod method "get-file-object-thumbnails" [_ {:keys [file-id tag]}]
  (into {}
        (comp (filter (fn [[_ v]] (or (nil? tag) (= tag (:tag v)))))
              (map (fn [[k v]] [k (thumbnail-uri (:media-id v))])))
        (:thumbnails (design! file-id))))
(defmethod method "delete-file-object-thumbnails" [_ {:keys [object-ids]}]
  (swap! designs update-vals (fn [d] (update d :thumbnails #(apply dissoc % object-ids))))
  nil)
(defmethod method "delete-file-object-thumbnail" [_ {:keys [file-id object-id]}]
  (swap! designs update-in [file-id :thumbnails] dissoc object-id)
  nil)

;; --- Media. The bytes are the service worker's; here, what they are.

(defmethod method "clone-file-media-object" [_ {:keys [file-id id is-local]}]
  (let [media (or (get-in (design! file-id) [:media id])
                  (some #(get-in % [:media id]) (vals @designs))
                  (ex/raise :type :not-found :code :object-not-found))
        clone (assoc media :id (uuid/next) :is-local (boolean is-local) :file-id file-id)]
    (swap! designs assoc-in [file-id :media (:id clone)] clone)
    clone))

;; --- Versions

(def ^:private max-snapshots 20)
(defn- snapshot-row [s] (dissoc s :data :features))

(defmethod method "get-file-snapshots" [_ {:keys [file-id]}]
  (->> (:snapshots (design! file-id)) (map snapshot-row) (sort-by :created-at) reverse vec))

(defn- take-snapshot
  [file-id label created-by]
  (let [{:keys [file]} (design! file-id)
        row {:id (uuid/next) :file-id file-id :label label :revn (:revn file) :created-by created-by
             :profile-id profile-id :created-at (ct/now) :data (:data file) :features (:features file)}]
    (swap! designs update-in [file-id :snapshots]
           (fn [all] (vec (take-last max-snapshots (conj (vec all) row)))))
    (snapshot-row row)))

(defmethod method "create-file-snapshot" [_ {:keys [file-id label]}]
  (take-snapshot file-id (or label "Version") "user"))
(defmethod method "update-file-snapshot" [_ {:keys [id label]}]
  (swap! designs update-vals
         (fn [d] (update d :snapshots (fn [all] (mapv #(cond-> % (= id (:id %)) (assoc :label label :created-by "user")) all)))))
  (->> (vals @designs) (mapcat :snapshots) (filter #(= id (:id %))) first snapshot-row))
(defmethod method "delete-file-snapshot" [_ {:keys [id]}]
  (swap! designs update-vals (fn [d] (update d :snapshots #(vec (remove (fn [s] (= id (:id s))) %)))))
  nil)
(defmethod method "lock-file-snapshot" [_ _] nil)
(defmethod method "unlock-file-snapshot" [_ _] nil)
(defmethod method "get-file-snapshot" [_ {:keys [file-id id]}]
  (let [{:keys [file snapshots]} (design! file-id)
        s (or (first (filter #(= id (:id %)) snapshots)) (ex/raise :type :not-found :code :snapshot-not-found))]
    (response (assoc file :data (:data s) :features (:features s) :label (:label s)))))
(defmethod method "restore-file-snapshot" [_ {:keys [file-id id]}]
  (let [{:keys [snapshots]} (design! file-id)
        s (or (first (filter #(= id (:id %)) snapshots)) (ex/raise :type :not-found :code :snapshot-not-found))]
    ;; What is replaced is kept too: going back is never a loss.
    (take-snapshot file-id "Avant retour en arrière" "system")
    (swap! designs update-in [file-id :file]
           (fn [file] (-> file
                          (assoc :data (:data s) :features (:features s) :modified-at (ct/now))
                          (update :vern inc))))
    {:label (:label s) :id id}))

;; --- Comments

(defn- thread-row
  [{:keys [comments] :as thread}]
  (-> (dissoc thread :comments)
      (assoc :content (:content (first comments)) :count-comments (count comments)
             :count-unread-comments 0 :file-name "" :project-id project-id
             :participants #{profile-id})))

(defn- find-thread
  [id]
  (or (some (fn [[design {:keys [threads]}]] (when-let [th (get threads id)] [design th])) @designs)
      (ex/raise :type :not-found :code :object-not-found)))

(defn- change-thread!
  [id f & args]
  (let [[design] (find-thread id)]
    (apply swap! designs update-in [design :threads id] f args)
    (thread-row (get-in @designs [design :threads id]))))

(defn- new-comment
  [thread-id content]
  {:id (uuid/next) :thread-id thread-id :owner-id profile-id :content content
   :created-at (ct/now) :modified-at (ct/now)})

(defmethod method "get-comment-threads" [_ {:keys [file-id]}]
  (if-let [d (get @designs file-id)] (mapv thread-row (vals (:threads d))) []))
(defmethod method "get-comment-thread" [_ {:keys [id]}] (thread-row (second (find-thread id))))
(defmethod method "get-comments" [_ {:keys [thread-id]}] (vec (:comments (second (find-thread thread-id)))))
(defmethod method "create-comment-thread" [_ {:keys [file-id page-id position content frame-id]}]
  (let [{:keys [file threads]} (design! file-id)
        id (uuid/next)
        thread {:id id :file-id file-id :page-id page-id :owner-id profile-id :position position
                :frame-id frame-id :is-resolved false
                :page-name (get-in file [:data :pages-index page-id :name])
                :seqn (inc (reduce max 0 (map :seqn (vals threads))))
                :created-at (ct/now) :modified-at (ct/now)
                :comments [(new-comment id content)]}]
    (swap! designs assoc-in [file-id :threads id] thread)
    (thread-row thread)))
(defmethod method "create-comment" [_ {:keys [thread-id content]}]
  (let [c (new-comment thread-id content)]
    (change-thread! thread-id update :comments conj c)
    c))
(defmethod method "update-comment-thread" [_ {:keys [id is-resolved]}]
  (change-thread! id assoc :is-resolved is-resolved :modified-at (ct/now)))
(defmethod method "update-comment-thread-status" [_ _] nil)
(defmethod method "update-comment-thread-position" [_ {:keys [id position frame-id]}]
  (change-thread! id assoc :position position :frame-id frame-id) nil)
(defmethod method "update-comment-thread-frame" [_ {:keys [id frame-id]}]
  (change-thread! id assoc :frame-id frame-id) nil)
(defmethod method "update-comment" [_ {:keys [id content]}]
  (swap! designs update-vals
         (fn [d] (update d :threads update-vals
                         (fn [th] (update th :comments (fn [all] (mapv #(cond-> % (= id (:id %)) (assoc :content content :modified-at (ct/now))) all)))))))
  nil)
(defmethod method "delete-comment" [_ {:keys [id]}]
  (swap! designs update-vals
         (fn [d] (update d :threads update-vals
                         (fn [th] (update th :comments #(vec (remove (fn [c] (= id (:id c))) %)))))))
  nil)
(defmethod method "delete-comment-thread" [_ {:keys [id]}]
  (let [[design] (find-thread id)] (swap! designs update-in [design :threads] dissoc id) nil))

;; --- For the service worker

(defn- answer
  [status body]
  #js {:status status :body (t/encode-str body {:type :json-verbose})})

(defn- failure
  [cause]
  (let [data (ex-data cause)]
    (if (:type data)
      (answer (if (= :not-found (:type data)) 404 400)
              (-> (select-keys data [:type :code :hint]) (assoc :hint (or (:hint data) (ex-message cause)))))
      (answer 500 {:type :server-error :code :unexpected :hint (ex-message cause)}))))

(defn- read-query
  "A GET's params: ids are uuids, the rest is text."
  [query]
  (reduce-kv (fn [m k v] (assoc m (keyword k) (if (and (string? v) (uuid/parse* v)) (uuid/parse* v) v)))
             {} (js->clj query)))

(def ^:private writes?
  "Asked for by a GET or not, only these change a design."
  #{"update-file" "rename-file" "delete-file-object-thumbnails" "delete-file-object-thumbnail"
    "clone-file-media-object" "create-file-snapshot" "update-file-snapshot" "delete-file-snapshot"
    "restore-file-snapshot" "create-comment-thread" "create-comment" "update-comment-thread"
    "update-comment-thread-position" "update-comment-thread-frame" "update-comment" "delete-comment"
    "delete-comment-thread"})

(defn call
  "Answers one request. `changed` lists the designs to write on the device."
  [name body query]
  (try
    (let [params (merge (read-query query) (when (seq body) (t/decode-str body)))
          before @designs
          result (answer 200 (method name params))]
      (when (writes? name)
        (unchecked-set result "changed"
                       (into-array (keep (fn [[id d]] (when-not (identical? d (get before id)) (str id))) @designs))))
      result)
    (catch :default cause (failure cause))))

(defn open-design
  "Loads a design kept on the device, or makes an empty one."
  [id text ^js options]
  (let [id     (uuid/uuid id)
        name   (or (.-name options) "Sans titre")
        design (if text
                 (let [design (t/decode-str text)
                       file   (:file design)
                       file   (binding [cfeat/*current* (:features file)
                                        cfeat/*previous* (:features file)]
                                (cond-> file (fmg/need-migration? file) (fmg/migrate-file {})))]
                   (assoc design :file (assoc file :name name)
                          :thumbnails (if-let [made (.-thumbnails options)] (t/decode-str made) {})))
                 {:file (binding [cfeat/*current* features]
                          (ctf/make-file {:id id :project-id project-id :name name :revn 0
                                          :is-shared false :features features
                                          :migrations fmg/available-migrations}))
                  :media {} :thumbnails {} :snapshots [] :threads {}})]
    (swap! person merge (cond-> {}
                          (.-person options) (assoc :name (.-person options))
                          (.-theme options) (assoc :theme (.-theme options))))
    (swap! designs assoc id design)
    nil))

(defn close-design [id] (swap! designs dissoc (uuid/uuid id)) nil)

(defn dump
  "A design as text, to keep. Compact: it is read back by this code only."
  [id]
  (t/encode-str (dissoc (design! (uuid/uuid id)) :thumbnails)))

(defn thumbnails
  "Which pictures of boards and components were made here. Apart from the
  design: they follow from it, and must not make it look edited."
  [id]
  (t/encode-str (:thumbnails (design! (uuid/uuid id)))))

(defn add-media
  "Records a picture whose bytes the service worker has kept under `hash`."
  [file-id ^js info]
  (try
    (let [file-id (uuid/uuid file-id)
          media {:id (uuid/next) :file-id file-id :name (.-name info) :width (.-width info) :height (.-height info)
                 :mtype (.-mtype info) :hash (.-hash info) :is-local (.-isLocal info)
                 :media-id (uuid/next) :created-at (ct/now)}]
      (design! file-id)
      (swap! designs assoc-in [file-id :media (:id media)] media)
      (answer 200 media))
    (catch :default cause (failure cause))))

(defn add-thumbnail
  [file-id object-id tag hash]
  (try
    (let [file-id (uuid/uuid file-id) id (uuid/next)]
      (design! file-id)
      (swap! designs assoc-in [file-id :thumbnails object-id] {:media-id id :hash hash :tag (or tag "frame")})
      (answer 200 {:file-id file-id :object-id object-id :tag (or tag "frame") :media-id id}))
    (catch :default cause (failure cause))))

(defn asset
  "The picture an id stands for, whichever open design holds it."
  [id]
  (let [id (uuid/parse* id)]
    (some (fn [{:keys [media thumbnails]}]
            (if-let [m (get media id)]
              #js {:hash (:hash m) :mtype (:mtype m)}
              (when-let [thumb (some #(when (= id (:media-id %)) %) (vals thumbnails))]
                #js {:hash (:hash thumb)})))
          (vals @designs))))

(defn to-penpot
  "The files of a .penpot archive, that any Penpot opens: pairs of a path and
  its content, text or Blob. `blobs` holds the design's pictures by hash."
  [id ^js blobs]
  (let [{:keys [file media]} (design! (uuid/uuid id))
        media (into {} (filter (fn [[_ m]] (.has blobs (:hash m)))) media)]
    (into-array
     (map (fn [[path data]] #js [path (force data)])
          (#'export/generate-procs
     (atom {::fb/files {(:id file) file}
            ::fb/file-media (into {} (map (fn [[id m]] [id (-> (select-keys m [:id :name :width :height :mtype :media-id :file-id :is-local])
                                                              (assoc :created-at (ct/now)))])) media)
            ::fb/media (into {} (map (fn [[_ m]] [(:media-id m) {:id (:media-id m) :size (.-size (.get blobs (:hash m)))
                                                                :content-type (:mtype m) :bucket "file-media-object"
                                                                :hash (str "sha256:" (:hash m))}])) media)
            ::fb/blobs (into {} (map (fn [[_ m]] [(:media-id m) {:blob (.get blobs (:hash m))}])) media)}))))))

(defn describe
  "What Alvéa needs to know of an open design: the pictures it holds, by id."
  [id]
  (let [{:keys [file media thumbnails]} (design! (uuid/uuid id))
        pages (get-in file [:data :pages])]
    #js {:name (:name file)
         :revn (:revn file)
         :pages (count pages)
         :media (into-array (map (fn [[id m]] #js {:id (str id) :hash (:hash m) :mtype (:mtype m)}) media))
         :thumbnails (into-array (map (fn [[object v]] #js {:id (str (:media-id v)) :object object :hash (:hash v)}) thumbnails))
         :boards (into-array
                  (for [page-id pages
                        [_ shape] (get-in file [:data :pages-index page-id :objects])
                        :when (and (= :frame (:type shape)) (= uuid/zero (:parent-id shape)) (not= uuid/zero (:id shape)))]
                    #js {:id (str (:id shape)) :page (str page-id) :name (:name shape)
                         :x (get-in shape [:selrect :x]) :y (get-in shape [:selrect :y])}))}))
