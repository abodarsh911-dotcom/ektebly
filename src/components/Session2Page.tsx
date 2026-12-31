rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {

    // Global Safety Net (Default Deny)
    match /{document=**} {
      allow read, write: if false;
    }

    // حسابات رقم الهاتف (للسيرفر عبر REST API)
    match /phone_accounts/{phone} {
      allow read, write: if true;
    }

    // ---------------------------------------------------------
    // Global Hardened Primitives
    // ---------------------------------------------------------
    function isValidId(id) {
      return id is string && id.size() > 0 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\-]+$');
    }

    function incoming() {
      return request.resource.data;
    }

    function existing() {
      return resource.data;
    }

    function isSignedIn() {
      return request.auth != null;
    }

    function isPhoneAuthUser() {
      return isSignedIn()
        && request.auth.token.email is string
        && request.auth.token.email.matches('.*@phone\\.ektebly\\.app$');
    }

    function isVerified() {
      return isSignedIn() && (
        request.auth.token.email_verified == true ||
        isPhoneAuthUser()
      );
    }

    function isBootstrappedAdmin() {
      return isSignedIn() && (
        (request.auth.token.email_verified == true && request.auth.token.email == 'abodarsh911@gmail.com') ||
        request.auth.token.email == '01157258971@phone.ektebly.app' ||
        request.auth.token.email == '01151505979@phone.ektebly.app'
      );
    }

    function isAdmin() {
      return isSignedIn() && (
        isBootstrappedAdmin() ||
        exists(/databases/$(database)/documents/admins/$(request.auth.uid))
      );
    }

    function isOwner(ownerId) {
      return isSignedIn() && request.auth.uid == ownerId;
    }

    function isValidOptionalString(data, field, maxLen) {
      return !(field in data) || (data[field] is string && data[field].size() <= maxLen);
    }

    function isValidLanguage(lang) {
      return lang is string && lang in ['ar', 'en', 'fr', 'de', 'it', 'es'];
    }

    // ---------------------------------------------------------
    // Validation Blueprints
    // ---------------------------------------------------------
    function isValidUserProfile(data, userId) {
      return data.keys().hasAll(['uid', 'fullName', 'authProvider', 'createdAt', 'updatedAt'])
        && data.keys().hasOnly(['uid', 'fullName', 'phone', 'email', 'authProvider', 'ordersCount', 'createdAt', 'updatedAt'])
        && data.uid is string && data.uid == userId && data.uid.size() <= 128
        && data.fullName is string && data.fullName.size() >= 2 && data.fullName.size() <= 120
        && data.authProvider is string && data.authProvider in ['google', 'phone']
        && isValidOptionalString(data, 'phone', 20)
        && isValidOptionalString(data, 'email', 180)
        && (!('ordersCount' in data) || (data.ordersCount is number && data.ordersCount >= 0 && data.ordersCount <= 10000))
        && data.createdAt is timestamp
        && data.updatedAt is timestamp;
    }

    function isValidAdminRecord(data, adminUid) {
      return data.keys().hasAll(['uid', 'createdAt'])
        && data.keys().hasOnly(['uid', 'label', 'phone', 'email', 'createdAt'])
        && data.uid is string && data.uid == adminUid && data.uid.size() <= 128
        && isValidOptionalString(data, 'label', 100)
        && isValidOptionalString(data, 'phone', 20)
        && isValidOptionalString(data, 'email', 180)
        && data.createdAt is timestamp;
    }

    function isValidResearchOrder(data) {
      return data.keys().hasAll([
          'ownerId', 'studentName', 'packageType', 'priceEgp', 'originalPriceEgp',
          'educationSystem', 'schoolName', 'educationalAdmin', 'paymentMethod',
          'senderPhone', 'status', 'subjectsCount', 'primaryTitle', 'primarySubject',
          'primaryLanguage', 'items', 'members', 'createdAt', 'updatedAt'
        ])
        && data.keys().hasOnly([
          'id', 'ownerId', 'studentName', 'studentContact', 'packageType', 'priceEgp',
          'originalPriceEgp', 'educationSystem', 'schoolName', 'educationalAdmin',
          'teacherName', 'groupName', 'startDate', 'dueDate', 'paymentMethod',
          'senderPhone', 'receiptRef', 'status', 'hasGenerationAlert', 'customPdfUrl',
          'subjectsCount', 'primaryTitle', 'primarySubject', 'primaryLanguage',
          'items', 'members', 'adminNote', 'sourceOrderId', 'mainQuestion',
          'createdAt', 'updatedAt'
        ])
        && isValidOptionalString(data, 'id', 128)
        && data.ownerId is string && data.ownerId.size() <= 128 && data.ownerId.matches('^[a-zA-Z0-9_\\-]+$')
        && data.studentName is string && data.studentName.size() >= 2 && data.studentName.size() <= 120
        && isValidOptionalString(data, 'studentContact', 180)
        && data.packageType is string && data.packageType in ['single', 'bundle4', 'session2']
        && data.priceEgp is number && data.priceEgp >= 1 && data.priceEgp <= 10000
        && data.originalPriceEgp is number && data.originalPriceEgp >= data.priceEgp && data.originalPriceEgp <= 20000
        && data.subjectsCount is number && (
          (data.packageType == 'single' && data.subjectsCount == 1) ||
          (data.packageType == 'bundle4' && data.subjectsCount == 4) ||
          (data.packageType == 'session2' && data.subjectsCount == 1)
        )
        && data.educationSystem is string && data.educationSystem in ['governmental', 'languages', 'baccalaureate']
        && data.schoolName is string && (
          (data.packageType == 'session2' && data.schoolName.size() <= 160) ||
          (data.schoolName.size() >= 2 && data.schoolName.size() <= 160)
        )
        && data.educationalAdmin is string && (
          (data.packageType == 'session2' && data.educationalAdmin.size() <= 160) ||
          (data.educationalAdmin.size() >= 2 && data.educationalAdmin.size() <= 160)
        )
        && isValidOptionalString(data, 'teacherName', 120)
        && isValidOptionalString(data, 'groupName', 120)
        && isValidOptionalString(data, 'startDate', 30)
        && isValidOptionalString(data, 'dueDate', 30)
        && isValidOptionalString(data, 'sourceOrderId', 128)
        && isValidOptionalString(data, 'mainQuestion', 500)
        && data.paymentMethod is string && data.paymentMethod in ['vodafone_cash', 'instapay']
        && data.senderPhone is string && data.senderPhone.size() >= 10 && data.senderPhone.size() <= 20
        && isValidOptionalString(data, 'receiptRef', 600)
        && data.status is string && data.status in ['pending_review', 'preparing', 'completed', 'rejected']
        && (!('hasGenerationAlert' in data) || data.hasGenerationAlert is bool)
        && isValidOptionalString(data, 'customPdfUrl', 800)
        && data.primaryTitle is string && data.primaryTitle.size() >= 2 && data.primaryTitle.size() <= 240
        && data.primarySubject is string && data.primarySubject.size() >= 2 && data.primarySubject.size() <= 120
        && isValidLanguage(data.primaryLanguage)
        && data.items is list && data.items.size() >= 1 && data.items.size() <= 4 && data.items[0] is map
        && data.members is list && (
          (data.packageType == 'session2' && data.members.size() >= 1 && data.members.size() <= 5) ||
          (data.members.size() >= 3 && data.members.size() <= 5)
        ) && data.members[0] is map
        && isValidOptionalString(data, 'adminNote', 500)
        && data.createdAt is timestamp
        && data.updatedAt is timestamp;
    }

    function isValidAttachment(data, orderId) {
      return data.keys().hasAll(['orderId', 'ownerId', 'kind', 'mimeType', 'dataUrl', 'createdAt'])
        && data.keys().hasOnly(['orderId', 'ownerId', 'kind', 'mimeType', 'dataUrl', 'fileName', 'createdAt'])
        && data.orderId is string && data.orderId == orderId && data.orderId.size() <= 128
        && data.ownerId is string && data.ownerId.size() <= 128
        && data.kind is string && data.kind in ['receipt_image', 'custom_pdf']
        && data.mimeType is string && data.mimeType.size() <= 100
        && data.dataUrl is string && data.dataUrl.size() > 0 && data.dataUrl.size() <= 850000
        && isValidOptionalString(data, 'fileName', 160)
        && data.createdAt is timestamp;
    }

    function isValidResearchSection(data, orderId) {
      return data.keys().hasAll(['orderId', 'ownerId', 'subjectIndex', 'sectionIndex', 'title', 'content', 'language', 'wordCount', 'createdAt'])
        && data.keys().hasOnly(['orderId', 'ownerId', 'subjectIndex', 'sectionIndex', 'title', 'content', 'language', 'wordCount', 'createdAt'])
        && data.orderId is string && data.orderId == orderId && data.orderId.size() <= 128
        && data.ownerId is string && data.ownerId.size() <= 128
        && data.subjectIndex is number && data.subjectIndex >= 0 && data.subjectIndex <= 4
        && data.sectionIndex is number && data.sectionIndex >= 0 && data.sectionIndex <= 40
        && data.title is string && data.title.size() > 0 && data.title.size() <= 240
        && data.content is string && data.content.size() > 0 && data.content.size() <= 60000
        && isValidLanguage(data.language)
        && data.wordCount is number && data.wordCount >= 0 && data.wordCount <= 15000
        && data.createdAt is timestamp;
    }

    function isValidPaymentSettings(data) {
      return data.keys().hasAll(['vodafoneCash', 'instapay', 'updatedAt'])
        && data.keys().hasOnly(['vodafoneCash', 'instapay', 'updatedAt'])
        && data.vodafoneCash is string && data.vodafoneCash.size() <= 30
        && data.instapay is string && data.instapay.size() <= 100
        && data.updatedAt is timestamp;
    }

    function isValidPricingSettings(data) {
      return data.keys().hasAll(['singlePrice', 'singleOldPrice', 'bundle4Price', 'bundle4OldPrice', 'updatedAt'])
        && data.keys().hasOnly(['singlePrice', 'singleOldPrice', 'bundle4Price', 'bundle4OldPrice', 'updatedAt'])
        && data.singlePrice is number && data.singlePrice >= 1 && data.singlePrice <= 10000
        && data.singleOldPrice is number && data.singleOldPrice >= data.singlePrice && data.singleOldPrice <= 20000
        && data.bundle4Price is number && data.bundle4Price >= 1 && data.bundle4Price <= 10000
        && data.bundle4OldPrice is number && data.bundle4OldPrice >= data.bundle4Price && data.bundle4OldPrice <= 20000
        && data.updatedAt is timestamp;
    }

    function isValidAdminApiConfig(data) {
      return data.keys().hasAll(['keyTier', 'updatedAt'])
        && data.keys().hasOnly(['apiKey', 'keyTier', 'modelName', 'updatedAt'])
        && isValidOptionalString(data, 'apiKey', 300)
        && data.keyTier is string && data.keyTier in ['free', 'paid', 'server_default']
        && isValidOptionalString(data, 'modelName', 100)
        && data.updatedAt is timestamp;
    }

    function isValidSystemAlert(data) {
      return data.keys().hasAll(['orderId', 'subject', 'code', 'message', 'resolved', 'createdAt'])
        && data.keys().hasOnly(['orderId', 'subject', 'code', 'message', 'resolved', 'createdAt'])
        && data.orderId is string && data.orderId.size() <= 128
        && data.subject is string && data.subject.size() <= 160
        && data.code is string && data.code.size() <= 60
        && data.message is string && data.message.size() <= 600
        && data.resolved is bool
        && data.createdAt is timestamp;
    }

    // ---------------------------------------------------------
    // Collection Rules
    // ---------------------------------------------------------

    match /test/connection {
      allow read, write: if false;
    }

    match /users/{userId} {
      allow get: if isValidId(userId) && (isOwner(userId) || isAdmin());
      allow list: if isAdmin();
      allow create: if isValidId(userId)
        && isVerified()
        && isOwner(userId)
        && isValidUserProfile(incoming(), userId)
        && incoming().createdAt == request.time
        && incoming().updatedAt == request.time;
      allow update: if isValidId(userId)
        && isValidUserProfile(incoming(), userId)
        && incoming().uid == existing().uid
        && incoming().createdAt == existing().createdAt
        && incoming().updatedAt == request.time
        && (
          isAdmin() ||
          (isVerified() && isOwner(userId) && incoming().diff(existing()).affectedKeys().hasOnly(['fullName', 'phone', 'ordersCount', 'updatedAt']))
        );
      allow delete: if isValidId(userId) && isAdmin();
    }

    match /admins/{adminUid} {
      allow get: if isValidId(adminUid) && (isOwner(adminUid) || isAdmin());
      allow list: if isAdmin();
      allow create: if isValidId(adminUid)
        && isAdmin()
        && isValidAdminRecord(incoming(), adminUid)
        && incoming().createdAt == request.time;
      allow update: if isValidId(adminUid)
        && isAdmin()
        && isValidAdminRecord(incoming(), adminUid)
        && incoming().uid == existing().uid
        && incoming().createdAt == existing().createdAt;
      allow delete: if isValidId(adminUid) && isAdmin();
    }

    match /orders/{orderId} {
      allow get: if isValidId(orderId) && (isAdmin() || (isSignedIn() && existing().ownerId == request.auth.uid));
      allow list: if isAdmin() || (isSignedIn() && resource.data.ownerId == request.auth.uid);

      allow create: if isValidId(orderId)
        && isVerified()
        && isValidResearchOrder(incoming())
        && incoming().ownerId == request.auth.uid
        && incoming().status == 'pending_review'
        && (!('hasGenerationAlert' in incoming()) || incoming().hasGenerationAlert == false)
        && !('customPdfUrl' in incoming())
        && !('adminNote' in incoming())
        && incoming().createdAt == request.time
        && incoming().updatedAt == request.time;

      allow update: if isValidId(orderId)
        && isValidResearchOrder(incoming())
        && incoming().ownerId == existing().ownerId
        && incoming().createdAt == existing().createdAt
        && incoming().updatedAt == request.time
        && (
          (isAdmin() && incoming().diff(existing()).affectedKeys().hasOnly([
            'status', 'hasGenerationAlert', 'customPdfUrl', 'adminNote', 'receiptRef', 'updatedAt'
          ])) ||
          (isSignedIn()
            && existing().ownerId == request.auth.uid
            && existing().receiptRef == 'pending_upload'
            && incoming().diff(existing()).affectedKeys().hasOnly(['receiptRef', 'updatedAt']))
        );

      allow delete: if isValidId(orderId) && isAdmin();

      match /attachments/{attachmentId} {
        allow get: if isValidId(orderId) && isValidId(attachmentId) && (
          isAdmin() ||
          (isSignedIn() && get(/databases/$(database)/documents/orders/$(orderId)).data.ownerId == request.auth.uid)
        );
        allow list: if isAdmin() || (
          isSignedIn() && get(/databases/$(database)/documents/orders/$(orderId)).data.ownerId == request.auth.uid
        );
        allow create: if isValidId(orderId) && isValidId(attachmentId)
          && isValidAttachment(incoming(), orderId)
          && incoming().createdAt == request.time
          && (
            isAdmin() ||
            (isVerified()
              && incoming().ownerId == request.auth.uid
              && incoming().kind == 'receipt_image'
              && get(/databases/$(database)/documents/orders/$(orderId)).data.ownerId == request.auth.uid)
          );
        allow update: if isValidId(orderId) && isValidId(attachmentId)
          && isAdmin()
          && isValidAttachment(incoming(), orderId)
          && incoming().ownerId == existing().ownerId
          && incoming().createdAt == existing().createdAt;
        allow delete: if isValidId(orderId) && isValidId(attachmentId) && isAdmin();
      }

      match /research/{sectionId} {
        allow get: if isValidId(orderId) && isValidId(sectionId) && (
          isAdmin() || (
            isSignedIn()
            && get(/databases/$(database)/documents/orders/$(orderId)).data.ownerId == request.auth.uid
            && get(/databases/$(database)/documents/orders/$(orderId)).data.status == 'completed'
          )
        );
        allow list: if isAdmin() || (
          isSignedIn()
          && get(/databases/$(database)/documents/orders/$(orderId)).data.ownerId == request.auth.uid
          && get(/databases/$(database)/documents/orders/$(orderId)).data.status == 'completed'
        );
        allow create: if isValidId(orderId) && isValidId(sectionId)
          && isAdmin()
          && isValidResearchSection(incoming(), orderId)
          && incoming().createdAt == request.time;
        allow update: if isValidId(orderId) && isValidId(sectionId)
          && isAdmin()
          && isValidResearchSection(incoming(), orderId)
          && incoming().orderId == existing().orderId
          && incoming().ownerId == existing().ownerId
          && incoming().createdAt == existing().createdAt;
        allow delete: if isValidId(orderId) && isValidId(sectionId) && isAdmin();
      }
    }

    match /settings/payment {
      allow get: if true;
      allow list: if false;
      allow create, update: if isAdmin()
        && isValidPaymentSettings(incoming())
        && incoming().updatedAt == request.time;
      allow delete: if false;
    }

    match /settings/pricing {
      allow get: if true;
      allow list: if false;
      allow create, update: if isAdmin()
        && isValidPricingSettings(incoming())
        && incoming().updatedAt == request.time;
      allow delete: if false;
    }

    match /admin_config/api {
      allow get: if isAdmin();
      allow list: if false;
      allow create, update: if isAdmin()
        && isValidAdminApiConfig(incoming())
        && incoming().updatedAt == request.time;
      allow delete: if isAdmin();
    }

    match /system_alerts/{alertId} {
      allow get: if isValidId(alertId) && isAdmin();
      allow list: if isAdmin();
      allow create: if isValidId(alertId)
        && isAdmin()
        && isValidSystemAlert(incoming())
        && incoming().createdAt == request.time;
      allow update: if isValidId(alertId)
        && isAdmin()
        && isValidSystemAlert(incoming())
        && incoming().createdAt == existing().createdAt
        && incoming().diff(existing()).affectedKeys().hasOnly(['resolved']);
      allow delete: if isValidId(alertId) && isAdmin();
    }
  }
}
